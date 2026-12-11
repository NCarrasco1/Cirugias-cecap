import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://oddydungwgrlzvoxjtrr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_jlK2TUKU6CJAFsa2qE7aoQ_8tdZpMku';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Atajo para buscar un elemento por su id
const $ = (id) => document.getElementById(id);

// Variables de estado de la app. Van arriba de todo porque el chequeo de sesión
// (más abajo) ya puede usarlas al arrancar: una variable "let" no existe
// hasta que se ejecuta su línea.
let librosPDF = null;       // librerías de PDF (se bajan en segundo plano)
let idEditando = null;      // null = cargando nuevo; un id = editando ese paciente
let temporizadorAviso;      // para esconder el aviso de arriba

// Interruptor de la IA que arma la ficha desde un texto o dictado.
// Mientras la Edge Function "interpretar" no exista, queda en false:
// "Nuevo paciente" abre directo la ficha. Para prenderla, cambiar a true.
const IA_ACTIVA = false;

// =====================================================================
// Pantallas: login, panel, nuevo (cargar/editar), historial y cuenta. Se muestra una sola a la vez.
// =====================================================================
function mostrarVista(nombre) {
  for (const vista of ['login', 'panel', 'nuevo', 'historial', 'cuenta']) {
    $(vista).hidden = vista !== nombre;
  }
  window.scrollTo(0, 0);
}

function mostrarPanel() {
  mostrarVista('panel');
  cargarCirugias();
  precargarPDF();
}

// =====================================================================
// Sesión
// =====================================================================

// Si ya hay una sesión guardada, ir directo al panel
const { data: { session } } = await supabase.auth.getSession();
if (session) {
  mostrarPanel();
}

$('form-login').addEventListener('submit', async (evento) => {
  evento.preventDefault();

  const email = $('email').value;
  const password = $('password').value;

  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    // Mensaje genérico a propósito: no revela si el email existe
    $('mensaje').textContent = 'Email o contraseña incorrectos';
    return;
  }

  $('mensaje').textContent = '';
  mostrarPanel();
});

$('btn-salir').addEventListener('click', async () => {
  await supabase.auth.signOut();
  // Limpiar todo lo que tenga datos de pacientes
  $('lista').replaceChildren();
  $('lista-historial').replaceChildren();
  limpiarNuevo();
  $('form-cuenta').reset();
  mostrarVista('login');
});

// =====================================================================
// Lista de cirugías
// =====================================================================
async function cargarCirugias() {
  const { data, error } = await supabase
    .from('cirugias')
    .select('*, autora:equipo(nombre)')
    .eq('estado', 'pendiente')
    .order('fecha_cirugia', { ascending: true })
    .order('hora', { ascending: true, nullsFirst: false });

  const lista = $('lista');
  lista.replaceChildren();

  if (error) {
    lista.textContent = 'No se pudieron cargar las cirugías.';
    console.error(error);
    return;
  }

  if (data.length === 0) {
    lista.textContent = 'No hay cirugías pendientes. Cargá la primera con “Nuevo paciente”.';
    return;
  }

  dibujarPorDia(lista, data, 'pendientes');
}

// Agrupa una lista de cirugías por día y la dibuja dentro de "contenedor".
// La usan la lista de pendientes y el historial.
function dibujarPorDia(contenedor, data, modo) {
  // Agrupar por día (ya vienen ordenadas por fecha)
  const porDia = {};
  for (const c of data) {
    const dia = c.fecha_cirugia ?? 'sin-fecha';
    if (!porDia[dia]) {
      porDia[dia] = [];
    }
    porDia[dia].push(c);
  }

  // Dibujar cada día con sus pacientes
  for (const [dia, cirugias] of Object.entries(porDia)) {
    const grupo = document.createElement('section');
    grupo.className = 'dia';

    const tituloDia = document.createElement('h2');
    tituloDia.className = 'dia-titulo';
    tituloDia.textContent = formatearDia(dia);

    const cantidad = document.createElement('p');
    cantidad.className = 'dia-cantidad';
    cantidad.textContent = cirugias.length === 1 ? '1 cirugía' : `${cirugias.length} cirugías`;

    // Encabezado del día: título y cantidad a la izquierda, botón PDF a la derecha
    const encabezado = document.createElement('div');
    encabezado.className = 'dia-encabezado';
    const textos = document.createElement('div');
    textos.append(tituloDia, cantidad);
    encabezado.append(textos);

    if (modo === 'pendientes' && dia !== 'sin-fecha') {
      const botonPDF = document.createElement('button');
      botonPDF.type = 'button';
      botonPDF.className = 'boton-pdf';
      botonPDF.textContent = 'PDF';
      botonPDF.setAttribute('aria-label', `Descargar la lista del ${formatearDia(dia)} en PDF`);
      botonPDF.addEventListener('click', () => descargarPDF(dia, cirugias, botonPDF));
      encabezado.append(botonPDF);
    }

    const hoja = document.createElement('ul');
    hoja.className = 'hoja';
    for (const c of cirugias) {
      hoja.append(crearFila(c, modo));
    }

    grupo.append(encabezado, hoja);
    contenedor.append(grupo);
  }
}

// Una fila por paciente.
// Siempre textContent (nunca innerHTML): los datos los escribe gente (protección XSS).
function crearFila(c, modo = 'pendientes') {
  const fila = document.createElement('li');
  fila.className = 'paciente';

  const nombre = document.createElement('h3');
  nombre.className = 'paciente-nombre';
  nombre.textContent = c.paciente_edad
    ? `${c.paciente_nombre}, ${c.paciente_edad}`
    : c.paciente_nombre;

  const diagnostico = document.createElement('p');
  diagnostico.className = 'paciente-diagnostico';
  diagnostico.textContent = c.diagnostico ?? 'Diagnóstico sin cargar';

  const ubicacion = document.createElement('p');
  ubicacion.className = 'paciente-ubicacion';
  ubicacion.textContent = c.ubicacion ?? 'Ubicación sin cargar';

  const tamano = document.createElement('p');
  tamano.className = 'paciente-tamano';
  tamano.textContent = c.tamano_cm ? `${formatearCm(c.tamano_cm)} cm` : '—';
  tamano.setAttribute('aria-label', c.tamano_cm ? `Lesión de ${formatearCm(c.tamano_cm)} centímetros` : 'Tamaño sin cargar');

  // Hora (si tiene) arriba del nombre
  if (c.hora) {
    const hora = document.createElement('p');
    hora.className = 'paciente-hora';
    hora.textContent = formatearHora(c.hora);
    fila.append(hora);
  }

  fila.append(nombre, diagnostico, ubicacion, tamano);

  // Datos administrativos: tipo de cirugía, obra social, DNI, teléfono
  const datos = document.createElement('ul');
  datos.className = 'paciente-datos';
  const agregarDato = (texto) => {
    const item = document.createElement('li');
    item.textContent = texto;
    datos.append(item);
    return item;
  };
  if (c.procedimiento) agregarDato(c.procedimiento);
  if (c.obra_social) agregarDato(c.obra_social);
  if (c.paciente_dni) agregarDato(`DNI ${formatearDni(c.paciente_dni)}`);
  if (c.paciente_telefono) {
    // El teléfono es un link: tocándolo, el celular llama
    const item = agregarDato('');
    const enlace = document.createElement('a');
    enlace.href = `tel:${c.paciente_telefono.replace(/[^\d+]/g, '')}`;
    enlace.textContent = c.paciente_telefono;
    item.append(enlace);
  }
  if (datos.children.length > 0) fila.append(datos);

  // Quién lo cargó y cuándo (viene de la tabla equipo, gracias al join del select)
  if (c.autora) {
    const carga = document.createElement('p');
    carga.className = 'paciente-carga';
    carga.textContent = `Cargó ${c.autora.nombre} el ${formatearDiaCorto(c.creado_en)}`;
    fila.append(carga);
  }

  if (c.notas) {
    const notas = document.createElement('p');
    notas.className = 'paciente-notas';
    notas.textContent = c.notas;
    fila.append(notas);
  }

  // Acciones sobre el paciente: distintas en la lista y en el historial
  const acciones = document.createElement('div');
  acciones.className = 'paciente-acciones';

  if (modo === 'historial') {
    const estado = document.createElement('p');
    estado.className = `paciente-estado estado-${c.estado}`;
    estado.textContent = c.estado === 'operado' ? 'Operado' : 'Cancelado';
    fila.append(estado);

    acciones.append(
      crearBotonAccion('Volver a pendiente', `Volver a poner a ${c.paciente_nombre} como pendiente`, () => volverAPendiente(c)),
    );
  } else {
    acciones.append(
      crearBotonAccion('Operado', `Marcar a ${c.paciente_nombre} como operado`, () => cambiarEstado(c, 'operado')),
      crearBotonAccion('Editar', `Editar los datos de ${c.paciente_nombre}`, () => editarPaciente(c)),
      crearBotonAccion('Cancelar cirugía', `Cancelar la cirugía de ${c.paciente_nombre}`, () => cambiarEstado(c, 'cancelado')),
    );
  }
  fila.append(acciones);

  return fila;
}

// aria-label: lo que lee un lector de pantalla (dice de qué paciente es cada botón)
function crearBotonAccion(texto, descripcion, alTocar) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.textContent = texto;
  boton.setAttribute('aria-label', descripcion);
  boton.addEventListener('click', alTocar);
  return boton;
}

// Operado o cancelado: el paciente sale de la lista (no se borra, cambia su estado)
async function cambiarEstado(c, estado) {
  const pregunta = estado === 'operado'
    ? `¿Marcar a ${c.paciente_nombre} como operado? Sale de la lista.`
    : `¿Cancelar la cirugía de ${c.paciente_nombre}? Sale de la lista.`;
  if (!confirm(pregunta)) return;

  const { error } = await supabase.from('cirugias').update({ estado }).eq('id', c.id);
  if (error) {
    console.error(error);
    avisar('No se pudo actualizar. Probá de nuevo.');
    return;
  }

  await cargarCirugias();
  avisar(estado === 'operado' ? `${c.paciente_nombre}: operado` : `${c.paciente_nombre}: cirugía cancelada`, {
    textoBoton: 'Deshacer',
    alTocar: async () => {
      await supabase.from('cirugias').update({ estado: 'pendiente' }).eq('id', c.id);
      await cargarCirugias();
      avisar('Cambio deshecho');
    },
  });
}

// =====================================================================
// PDF de un día de cirugías (para la secretaria que organiza el quirófano)
// =====================================================================

// Las librerías de PDF se bajan en segundo plano al abrir el panel.
// Así, al tocar "PDF", el archivo se arma al instante y el iPhone deja abrir "Compartir".
function precargarPDF() {
  librosPDF ??= Promise.all([
    import('https://esm.sh/jspdf@2.5.2'),
    import('https://esm.sh/jspdf-autotable@3.8.4'),
  ]).catch((error) => {
    librosPDF = null; // si falla (sin internet), se reintenta la próxima vez
    throw error;
  });
  return librosPDF;
}

async function descargarPDF(dia, cirugias, boton) {
  boton.disabled = true;
  let jsPDF;
  let autoTable;
  try {
    const [modJsPDF, modAutoTable] = await precargarPDF();
    jsPDF = modJsPDF.jsPDF;
    // Según cómo se empaquete la librería, la función viene en un lugar u otro
    const posible = modAutoTable.default;
    autoTable = typeof posible === 'function' ? posible : posible?.default;
  } catch (error) {
    console.error(error);
    boton.disabled = false;
    avisar('No se pudo armar el PDF. Revisá la conexión.');
    return;
  }

  // Hoja A4 apaisada (más ancha, entran todas las columnas)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const titulo = `Cirugías - ${formatearDia(dia)}`;
  const generado = new Date().toLocaleDateString('es-AR');

  doc.setFontSize(16);
  doc.text(titulo, 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(94, 107, 103);
  doc.text(`${cirugias.length} ${cirugias.length === 1 ? 'paciente' : 'pacientes'} - generado el ${generado}`, 14, 23);

  autoTable(doc, {
    startY: 28,
    head: [['Hora', 'Paciente', 'Contacto', 'Obra social', 'Cirugía', 'Diagnóstico', 'Ubicación', 'Tamaño', 'Notas', 'Cargó']],
    body: cirugias.map((c) => [
      c.hora ? formatearHora(c.hora) : '',
      // Varias líneas en una celda: nombre, DNI, nacimiento y edad
      [
        c.paciente_nombre,
        c.paciente_dni ? `DNI ${formatearDni(c.paciente_dni)}` : '',
        c.paciente_nacimiento ? `Nac. ${formatearFechaCorta(c.paciente_nacimiento)}` : '',
        c.paciente_edad ? `${c.paciente_edad} años` : '',
      ].filter(Boolean).join('\n'),
      [c.paciente_telefono, c.paciente_email].filter(Boolean).join('\n'),
      c.obra_social ?? '',
      c.procedimiento ?? '',
      c.diagnostico ?? '',
      c.ubicacion ?? '',
      c.tamano_cm ? `${formatearCm(c.tamano_cm)} cm` : '',
      c.notas ?? '',
      c.autora?.nombre ?? '',
    ]),
    styles: { fontSize: 8, cellPadding: 1.8, valign: 'top' },
    headStyles: { fillColor: [90, 62, 155] }, // el violeta de la app
    columnStyles: {
      0: { cellWidth: 12, fontStyle: 'bold' },
      1: { cellWidth: 38 },
      2: { cellWidth: 40 },
      7: { cellWidth: 15 },
    },
    // El nombre (primera línea de la celda Paciente) en negrita
    didParseCell: (dato) => {
      if (dato.section === 'body' && dato.column.index === 1) dato.cell.styles.fontStyle = 'bold';
    },
    didDrawPage: () => {
      // Pie de cada página: aviso de privacidad y número de página
      const alto = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(94, 107, 103);
      doc.text('Contiene datos de pacientes. Uso interno: no reenviar ni dejar copias innecesarias.', 14, alto - 8);
      doc.text(`Página ${doc.getNumberOfPages()}`, doc.internal.pageSize.getWidth() - 14, alto - 8, { align: 'right' });
    },
  });

  const nombreArchivo = `cirugias-${dia}.pdf`;
  const archivo = new File([doc.output('blob')], nombreArchivo, { type: 'application/pdf' });
  boton.disabled = false;

  // En el celular (pantalla táctil): abrir "Compartir" (WhatsApp, Mail, Archivos…).
  // En la PC (mouse): descargar directo. Windows también tiene "Compartir", pero ahí molesta más de lo que ayuda.
  const esCelular = window.matchMedia('(pointer: coarse)').matches;
  if (esCelular && navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: titulo });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return; // la persona cerró el menú de compartir
    }
  }
  doc.save(nombreArchivo);
}

// =====================================================================
// Historial: operados y cancelados, del más reciente al más viejo
// =====================================================================
$('btn-historial').addEventListener('click', () => {
  mostrarVista('historial');
  cargarHistorial();
});

$('btn-cerrar-historial').addEventListener('click', () => {
  $('lista-historial').replaceChildren();
  mostrarPanel();
});

async function cargarHistorial() {
  const lista = $('lista-historial');
  lista.textContent = 'Cargando…';

  const { data, error } = await supabase
    .from('cirugias')
    .select('*, autora:equipo(nombre)')
    .neq('estado', 'pendiente')
    .order('fecha_cirugia', { ascending: false, nullsFirst: false })
    .order('hora', { ascending: true, nullsFirst: false })
    .limit(200);

  lista.replaceChildren();

  if (error) {
    lista.textContent = 'No se pudo cargar el historial.';
    console.error(error);
    return;
  }

  if (data.length === 0) {
    lista.textContent = 'Todavía no hay pacientes operados ni cancelados.';
    return;
  }

  dibujarPorDia(lista, data, 'historial');
}

async function volverAPendiente(c) {
  if (!confirm(`¿Volver a poner a ${c.paciente_nombre} en la lista de pendientes?`)) return;

  const { error } = await supabase.from('cirugias').update({ estado: 'pendiente' }).eq('id', c.id);
  if (error) {
    console.error(error);
    avisar('No se pudo actualizar. Probá de nuevo.');
    return;
  }

  await cargarHistorial();
  avisar(`${c.paciente_nombre} volvió a pendientes`);
}

// Editar: se reusa la misma ficha de "Nuevo paciente", ya completa
function editarPaciente(c) {
  limpiarNuevo();
  idEditando = c.id;
  $('titulo-nuevo').textContent = 'Editar paciente';
  $('btn-volver-texto').hidden = true;
  $('btn-ir-texto').hidden = true;
  mostrarVista('nuevo');
  mostrarFicha(c, '', '');
}

// =====================================================================
// Nuevo paciente
// Paso 1: texto libre o dictado → Paso 2: revisar la ficha → Guardar
// =====================================================================
$('btn-nuevo').addEventListener('click', () => {
  limpiarNuevo();
  mostrarVista('nuevo');
  if (IA_ACTIVA) {
    // Con IA: primero el texto libre
    $('paso-texto').hidden = false;
    $('texto-libre').focus();
  } else {
    // Sin IA: directo a la ficha para completar
    mostrarFicha({}, '', '');
  }
});

// Desde la ficha, ir al texto libre (solo con IA activa)
$('btn-ir-texto').addEventListener('click', () => {
  $('paso-ficha').hidden = true;
  $('paso-texto').hidden = false;
  $('texto-libre').focus();
});

$('btn-cancelar-nuevo').addEventListener('click', () => {
  limpiarNuevo();
  mostrarPanel();
});

// Paso 1 → 2: pedirle a la Edge Function "interpretar" que arme la ficha con IA
$('form-texto').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const texto = $('texto-libre').value.trim();
  if (!texto) return;

  const boton = $('btn-interpretar');
  boton.disabled = true;
  boton.textContent = 'Armando la ficha…';

  const { data, error } = await supabase.functions.invoke('interpretar', {
    body: { texto, hoy: hoyEnArgentina() },
  });

  boton.disabled = false;
  boton.textContent = 'Armar ficha';

  if (error || !data?.ficha) {
    console.error(error);
    mostrarFicha({}, texto, 'No se pudo armar la ficha automáticamente. Completá los datos a mano.');
    return;
  }

  mostrarFicha(data.ficha, texto, 'Revisá los datos antes de guardar.');
});

$('btn-a-mano').addEventListener('click', () => {
  mostrarFicha({}, $('texto-libre').value.trim(), '');
});

$('btn-volver-texto').addEventListener('click', () => {
  $('paso-ficha').hidden = true;
  $('paso-texto').hidden = false;
  $('texto-libre').focus();
});

// =====================================================================
// Validación de la ficha
// Cada regla recibe lo escrito y devuelve '' si está bien, o el mensaje de error.
// La base vuelve a controlar lo importante (por ejemplo, el DNI con su "check"),
// pero acá se avisa antes, en el campo justo y con palabras claras.
// =====================================================================
const REGLAS = {
  paciente_nombre: (v) => (v.trim() === '' ? 'Escribí el nombre del paciente.' : ''),
  paciente_dni: (v) => {
    if (v.trim() === '') return '';
    if (/[^\d.\s]/.test(v)) return 'El DNI lleva solo números.';
    return /^\d{7,8}$/.test(v.replace(/\D/g, '')) ? '' : 'El DNI tiene que tener 7 u 8 números.';
  },
  paciente_nacimiento: (v) => (v && v > hoyEnArgentina() ? 'La fecha de nacimiento no puede ser futura.' : ''),
  paciente_edad: (v) => {
    if (v === '') return '';
    const edad = Number(v);
    return Number.isInteger(edad) && edad >= 0 && edad <= 120 ? '' : 'La edad tiene que ser un número entre 0 y 120.';
  },
  paciente_telefono: (v) =>
    v.trim() === '' || /^[\d\s()+-]{6,20}$/.test(v.trim()) ? '' : 'El teléfono lleva solo números (puede tener espacios o guiones).',
  paciente_email: (v) =>
    v.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? '' : 'Revisá el mail, por ejemplo nombre@gmail.com.',
  tamano_cm: (v) =>
    v.trim() === '' || /^\d{1,3}([,.]\d)?$/.test(v.trim()) ? '' : 'Escribí un número con hasta un decimal, por ejemplo 1,5.',
};

// Marca (o desmarca) un campo: borde rojo + mensaje debajo
function marcarCampo(input, mensaje) {
  const etiqueta = input.closest('label');
  let error = etiqueta.querySelector('.error-campo');

  if (mensaje) {
    if (!error) {
      error = document.createElement('span');
      error.className = 'error-campo';
      error.id = `error-${input.name}`;
      etiqueta.append(error);
    }
    error.textContent = mensaje;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', error.id); // el lector de pantalla lee el error
  } else {
    error?.remove();
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
}

// Revisa todos los campos con regla. Devuelve el primero con error (o null).
function validarFicha(formulario) {
  let primero = null;
  for (const [nombre, regla] of Object.entries(REGLAS)) {
    const input = formulario.elements[nombre];
    const mensaje = regla(input.value);
    marcarCampo(input, mensaje);
    if (mensaje && !primero) primero = input;
  }
  return primero;
}

function limpiarErrores(formulario) {
  for (const nombre of Object.keys(REGLAS)) {
    marcarCampo(formulario.elements[nombre], '');
  }
}

// Mientras se escribe: al salir de un campo se revisa, y si estaba en rojo,
// se vuelve a revisar con cada tecla para que el rojo se vaya apenas queda bien.
$('form-ficha').addEventListener('focusout', (evento) => {
  const input = evento.target;
  const regla = REGLAS[input.name];
  if (!regla) return;
  // Se espera un instante antes de mostrar el error: si la persona tocó "Guardar",
  // el mensaje nuevo empujaría el botón hacia abajo y el toque no le daría.
  setTimeout(() => marcarCampo(input, regla(input.value)), 250);
});

$('form-ficha').addEventListener('input', (evento) => {
  const regla = REGLAS[evento.target.name];
  if (regla && evento.target.getAttribute('aria-invalid') === 'true') {
    marcarCampo(evento.target, regla(evento.target.value));
  }
});

// Al cargar la fecha de nacimiento, la edad se completa sola (se puede corregir a mano)
$('form-ficha').elements.paciente_nacimiento.addEventListener('change', (evento) => {
  const nacimiento = evento.target.value;
  if (!nacimiento) return;
  const edad = calcularEdad(nacimiento);
  if (edad >= 0 && edad <= 120) {
    $('form-ficha').elements.paciente_edad.value = edad;
  }
});

// Completar el formulario de la ficha (con lo que armó la IA, o vacío)
function mostrarFicha(ficha, textoOriginal, aviso) {
  const campos = $('form-ficha').elements;
  limpiarErrores($('form-ficha'));
  campos.paciente_nombre.value = ficha.paciente_nombre ?? '';
  campos.paciente_edad.value = ficha.paciente_edad ?? '';
  campos.tamano_cm.value = ficha.tamano_cm != null ? formatearCm(ficha.tamano_cm) : '';
  campos.diagnostico.value = ficha.diagnostico ?? '';
  campos.ubicacion.value = ficha.ubicacion ?? '';
  campos.fecha_cirugia.value = ficha.fecha_cirugia ?? '';
  campos.notas.value = ficha.notas ?? '';
  campos.hora.value = ficha.hora ? formatearHora(ficha.hora) : '';
  campos.procedimiento.value = ficha.procedimiento ?? '';
  campos.paciente_dni.value = ficha.paciente_dni ?? '';
  campos.paciente_nacimiento.value = ficha.paciente_nacimiento ?? '';
  campos.paciente_telefono.value = ficha.paciente_telefono ?? '';
  campos.paciente_email.value = ficha.paciente_email ?? '';
  campos.obra_social.value = ficha.obra_social ?? '';

  $('ficha-aviso').textContent = aviso;
  $('texto-original-contenido').textContent = textoOriginal;
  $('texto-original').hidden = !textoOriginal;

  $('paso-texto').hidden = true;
  $('paso-ficha').hidden = false;
  window.scrollTo(0, 0);
  campos.paciente_nombre.focus();
}

// Guardar en Supabase. La base vuelve a controlar todo con RLS:
// que seas del equipo y que "cargado_por" sea tu propio usuario.
$('form-ficha').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const campos = evento.target.elements;

  // Primero, revisar los campos. Si hay errores, se marcan en rojo y se va al primero.
  const primerError = validarFicha(evento.target);
  if (primerError) {
    $('ficha-aviso').textContent = 'Revisá los campos marcados en rojo.';
    primerError.focus();
    primerError.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    mostrarVista('login');
    return;
  }

  const fila = {
    paciente_nombre: campos.paciente_nombre.value.trim(),
    paciente_edad: aEntero(campos.paciente_edad.value),
    tamano_cm: aDecimal(campos.tamano_cm.value),
    diagnostico: textoONull(campos.diagnostico.value),
    ubicacion: textoONull(campos.ubicacion.value),
    fecha_cirugia: campos.fecha_cirugia.value || null,
    notas: textoONull(campos.notas.value),
    hora: campos.hora.value || null,
    procedimiento: textoONull(campos.procedimiento.value),
    paciente_dni: soloDigitos(campos.paciente_dni.value),
    paciente_nacimiento: campos.paciente_nacimiento.value || null,
    paciente_telefono: textoONull(campos.paciente_telefono.value),
    paciente_email: textoONull(campos.paciente_email.value),
    obra_social: textoONull(campos.obra_social.value),
    cargado_por: session.user.id,
  };


  const boton = $('btn-guardar');
  boton.disabled = true;
  boton.textContent = 'Guardando…';

  // Editar = update de esa fila (sin tocar quién lo cargó). Nuevo = insert.
  const editando = idEditando !== null;
  let error;
  if (editando) {
    delete fila.cargado_por;
    ({ error } = await supabase.from('cirugias').update(fila).eq('id', idEditando));
  } else {
    ({ error } = await supabase.from('cirugias').insert(fila));
  }

  boton.disabled = false;
  boton.textContent = 'Guardar paciente';

  if (error) {
    console.error(error);
    $('ficha-aviso').textContent = error.code === '42501'
      ? 'No se pudo guardar: tu usuario no tiene permiso para cargar pacientes.'
      : 'No se pudo guardar. Revisá la conexión y probá de nuevo.';
    return;
  }

  limpiarNuevo();
  mostrarPanel();
  avisar(editando ? `Cambios guardados: ${fila.paciente_nombre}` : `Paciente guardado: ${fila.paciente_nombre}`);
});

function limpiarNuevo() {
  idEditando = null;
  limpiarErrores($('form-ficha'));
  $('titulo-nuevo').textContent = 'Nuevo paciente';
  $('btn-volver-texto').hidden = !IA_ACTIVA;
  $('btn-ir-texto').hidden = !IA_ACTIVA;
  $('form-texto').reset();
  $('form-ficha').reset();
  $('ficha-aviso').textContent = '';
  $('texto-original-contenido').textContent = '';
  $('texto-original').hidden = true;
  $('paso-ficha').hidden = true;
  $('paso-texto').hidden = true;
}

// Mensaje corto arriba de la pantalla, que se va solo.
// Opcional: un botón (por ejemplo "Deshacer") con lo que hace al tocarlo.
function avisar(texto, opciones = {}) {
  const aviso = $('aviso-global');
  const accion = $('aviso-accion');
  $('aviso-texto').textContent = texto;

  accion.hidden = !opciones.textoBoton;
  accion.textContent = opciones.textoBoton ?? '';
  accion.onclick = () => {
    aviso.hidden = true;
    opciones.alTocar?.();
  };

  aviso.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => {
    aviso.hidden = true;
  }, opciones.textoBoton ? 7000 : 4000);
}

// =====================================================================
// Cambiar contraseña
// =====================================================================
$('btn-cuenta').addEventListener('click', () => {
  $('form-cuenta').reset();
  $('cuenta-aviso').textContent = '';
  mostrarVista('cuenta');
});

$('btn-cancelar-cuenta').addEventListener('click', () => {
  $('form-cuenta').reset();
  mostrarPanel();
});

$('form-cuenta').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const { nueva, repetida } = evento.target.elements;

  if (nueva.value !== repetida.value) {
    $('cuenta-aviso').textContent = 'Las contraseñas no coinciden.';
    return;
  }

  const boton = $('btn-guardar-clave');
  boton.disabled = true;
  const { error } = await supabase.auth.updateUser({ password: nueva.value });
  boton.disabled = false;

  if (error) {
    console.error(error);
    const mensajes = {
      same_password: 'La contraseña nueva tiene que ser distinta de la actual.',
      weak_password: 'La contraseña es muy débil. Probá con una más larga.',
    };
    $('cuenta-aviso').textContent = mensajes[error.code] ?? 'No se pudo cambiar la contraseña. Probá de nuevo.';
    return;
  }

  evento.target.reset();
  mostrarPanel();
  avisar('Contraseña actualizada');
});

// =====================================================================
// Ayudantes de formato
// =====================================================================

// '2026-12-03' → 'Jueves, 3 de diciembre'
// Se arma la fecha en hora local: new Date('2026-12-03') la toma como UTC
// y en Argentina mostraría el día anterior.
function formatearDia(fechaTexto) {
  if (fechaTexto === 'sin-fecha') {
    return 'Sin fecha asignada';
  }
  const [anio, mes, dia] = fechaTexto.split('-').map(Number);
  const fecha = new Date(anio, mes - 1, dia);
  const texto = fecha.toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// '2026-11-27T18:49:13Z' → '27/11' (en hora de Argentina)
function formatearDiaCorto(fechaHora) {
  return new Date(fechaHora).toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'numeric',
  });
}

// 1.5 → '1,5'
function formatearCm(valor) {
  return Number(valor).toLocaleString('es-AR');
}

// La fecha de hoy en Argentina como 'YYYY-MM-DD' (para que la IA entienda "el jueves 10")
function hoyEnArgentina() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' });
}

// '08:30:00' → '08:30'
function formatearHora(hora) {
  return hora.slice(0, 5);
}

// '28396407' → '28.396.407'
function formatearDni(dni) {
  return Number(dni).toLocaleString('es-AR');
}

// '1980-08-01' → '01/08/1980' (sin pasar por Date, para no correr el día)
function formatearFechaCorta(fechaTexto) {
  const [anio, mes, dia] = fechaTexto.split('-');
  return `${dia}/${mes}/${anio}`;
}

// Edad cumplida a una fecha (por defecto, hoy)
function calcularEdad(nacimientoTexto, referencia = new Date()) {
  const [anio, mes, dia] = nacimientoTexto.split('-').map(Number);
  let edad = referencia.getFullYear() - anio;
  const yaCumplio =
    referencia.getMonth() + 1 > mes ||
    (referencia.getMonth() + 1 === mes && referencia.getDate() >= dia);
  if (!yaCumplio) edad -= 1;
  return edad;
}

// '28.396.407' → '28396407' · '' → null
function soloDigitos(texto) {
  const digitos = texto.replace(/\D/g, '');
  return digitos === '' ? null : digitos;
}

// '54' → 54 · '' → null
function aEntero(texto) {
  const numero = parseInt(texto, 10);
  return Number.isNaN(numero) ? null : numero;
}

// '1,5' → 1.5 · '' → null (acepta coma o punto)
function aDecimal(texto) {
  const numero = parseFloat(texto.replace(',', '.'));
  return Number.isNaN(numero) ? null : Math.round(numero * 10) / 10;
}

// '  ' → null · ' hola ' → 'hola'
function textoONull(texto) {
  const limpio = texto.trim();
  return limpio === '' ? null : limpio;
}
