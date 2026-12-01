import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://oddydungwgrlzvoxjtrr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_jlK2TUKU6CJAFsa2qE7aoQ_8tdZpMku';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Si ya hay una sesión guardada, ir directo al panel
const { data: { session } } = await supabase.auth.getSession();
if (session) {
  mostrarPanel();
}

// Login
const formLogin = document.getElementById('form-login');
const mensaje = document.getElementById('mensaje');

formLogin.addEventListener('submit', async (evento) => {
  evento.preventDefault();

  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;

  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    mensaje.textContent = 'Email o contraseña incorrectos';
    return;
  }

  mostrarPanel();
});

// Mostrar el panel y cargar los pacientes
function mostrarPanel() {
  document.getElementById('login').hidden = true;
  document.getElementById('panel').hidden = false;
  cargarCirugias();
}

// Traer las cirugías pendientes y dibujarlas
async function cargarCirugias() {
  const { data, error } = await supabase
    .from('cirugias')
    .select('*, autora:equipo(nombre)')
    .eq('estado', 'pendiente')
    .order('fecha_cirugia', { ascending: true });

  const lista = document.getElementById('lista');
  lista.replaceChildren();

  if (error) {
    lista.textContent = 'No se pudieron cargar las cirugías.';
    console.error(error);
    return;
  }

  if (data.length === 0) {
    lista.textContent = 'No hay cirugías pendientes.';
    return;
  }

  // Agrupar las cirugías por día (ya vienen ordenadas por fecha)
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
      hoja.append(crearFila(c));
    }

    grupo.append(tituloDia, cantidad, hoja);
    lista.append(grupo);
  }
}

// Salir
document.getElementById('btn-salir').addEventListener('click', async () => {
  await supabase.auth.signOut();
  document.getElementById('panel').hidden = true;
  document.getElementById('login').hidden = false;
  document.getElementById('lista').replaceChildren();
});

// Una fila por paciente.
// Siempre textContent (nunca innerHTML): los datos vienen de mensajes externos (protección XSS).
function crearFila(c) {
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

  return fila;
}

// '2026-12-03' → 'Jueves, 3 de diciembre'
// Se arma la fecha en hora local: new Date('2026-12-03') la toma como UTC y en Argentina mostraría el día anterior.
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

// 1.5 → '1,5'
function formatearCm(valor) {
  return Number(valor).toLocaleString('es-AR');
}

// '2026-11-27T18:49:13Z' → '27/11' (en hora de Argentina)
function formatearDiaCorto(fechaHora) {
  return new Date(fechaHora).toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'numeric',
  });
}
