import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://oddydungwgrlzvoxjtrr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_jlK2TUKU6CJAFsa2qE7aoQ_8tdZpMku';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Atajo para buscar un elemento por su id
const $ = (id) => document.getElementById(id);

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
    .order('fecha_cirugia', { ascending: true });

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

    const hoja = document.createElement('ul');
    hoja.className = 'hoja';
    for (const c of cirugias) {
      hoja.append(crearFila(c, modo));
    }

    grupo.append(tituloDia, cantidad, hoja);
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

  fila.append(nombre, diagnostico, ubicacion, tamano);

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
let idEditando = null;

function editarPaciente(c) {
  limpiarNuevo();
  idEditando = c.id;
  $('titulo-nuevo').textContent = 'Editar paciente';
  $('btn-volver-texto').hidden = true;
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

// Completar el formulario de la ficha (con lo que armó la IA, o vacío)
function mostrarFicha(ficha, textoOriginal, aviso) {
  const campos = $('form-ficha').elements;
  campos.paciente_nombre.value = ficha.paciente_nombre ?? '';
  campos.paciente_edad.value = ficha.paciente_edad ?? '';
  campos.tamano_cm.value = ficha.tamano_cm != null ? formatearCm(ficha.tamano_cm) : '';
  campos.diagnostico.value = ficha.diagnostico ?? '';
  campos.ubicacion.value = ficha.ubicacion ?? '';
  campos.fecha_cirugia.value = ficha.fecha_cirugia ?? '';
  campos.notas.value = ficha.notas ?? '';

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
  $('titulo-nuevo').textContent = 'Nuevo paciente';
  $('btn-volver-texto').hidden = false;
  $('form-texto').reset();
  $('form-ficha').reset();
  $('ficha-aviso').textContent = '';
  $('texto-original-contenido').textContent = '';
  $('texto-original').hidden = true;
  $('paso-ficha').hidden = true;
  $('paso-texto').hidden = false;
}

// Mensaje corto arriba de la pantalla, que se va solo.
// Opcional: un botón (por ejemplo "Deshacer") con lo que hace al tocarlo.
let temporizadorAviso;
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
