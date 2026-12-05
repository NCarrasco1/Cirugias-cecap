# Cirugías CECAP

Herramienta para que 3 dermatólogas organicen los pacientes de sus cirugías (casi siempre los jueves).
Cargan los datos de cada paciente (con el bot, más adelante) y esta página les muestra las próximas cirugías agrupadas por día.

## Cómo trabajamos (importante)
- **Front (HTML, CSS, JS de pantalla):** lo puede hacer Claude directamente. Explicale a Nico solo lo que tenga que ver con seguridad.
- **Back (SQL, RLS, permisos, Storage, bot, claves):** lo escribe **Nico**, paso a paso, para aprender. Claude explica el qué y el porqué, propone el código y Nico lo escribe y ejecuta. No hagas cambios de base de datos por tu cuenta.
- Respondé en español rioplatense.
- **Nico quiere entender todo lo que se construye.** Cada cambio (front o back) se explica: qué se hizo y por qué.
  Después de cada cambio, actualizá `EXPLICACION.md` con los conceptos nuevos, en lenguaje simple.

## Stack
- Página estática: `index.html`, `styles.css`, `app.js` (módulo ES, supabase-js desde esm.sh). Se prueba con Live Server en VS Code.
- Datos: Supabase, proyecto `cirugias-derma` (región São Paulo, plan Free).
- Publicada en GitHub Pages: https://ncarrasco1.github.io/Cirugias-cecap/ (repo público NCarrasco1/Cirugias-cecap, rama `main`; solo código, nunca datos de pacientes).
- Pendiente: autenticar Git en la PC (`gh auth login` + `gh auth setup-git`) y reconciliar la rama local `master` con `main` del remoto (el primer commit se subió por la web).

## Base de datos (ya creada)
- `equipo (user_id uuid PK → auth.users, nombre)`: quiénes pueden ver los datos.
- `cirugias (id uuid, paciente_nombre, paciente_edad, diagnostico, tamano_cm numeric(4,1), ubicacion, fecha_cirugia date, notas, estado 'pendiente'|'operado'|'cancelado', cargado_por → equipo, creado_en timestamptz)`.
- RLS activado en ambas. Función `public.es_del_equipo()` (security definer, search_path vacío).
- Policies: solo `select` para `authenticated` si `es_del_equipo()`.
- Grants: `select` a `authenticated`. A `anon` no se le da nada.
- El registro público está desactivado; los usuarios los crea el admin.

## Reglas de seguridad (no negociables)
1. En la página solo va la **publishable key**. La secret/service_role key nunca va en el front ni en el repo (solo en variables de entorno del servidor del bot).
2. Mostrar datos siempre con `textContent` / `createElement`. **Nunca `innerHTML`** con datos (XSS: los datos vienen de mensajes externos).
3. La seguridad la hace RLS en el servidor, no filtros en JS.
4. Mensajes de error de login genéricos (no revelar si un email existe).
5. Al salir, limpiar los datos de pantalla.
6. Fechas: construir en hora local (`new Date(a, m-1, d)`), nunca `new Date('YYYY-MM-DD')` (en Argentina muestra el día anterior).
7. Guardar lo mínimo; fotos en un bucket privado con links temporales; borrado después de la cirugía (plazo a definir).
8. Para pruebas usar solo pacientes inventados.

## Diseño (skill: frontend-design)
- Uso: celular, consulta rápida la noche anterior o en el quirófano.
- Idea central: el **violeta del marcador quirúrgico**. El tamaño de la lesión se muestra en un círculo punteado violeta. Es el único acento; el resto es sobrio.
- Colores: fondo `#EEF1F0`, hoja `#FFFFFF`, tinta `#1C2422`, tinta-suave `#5E6B67`, línea `#D5DCD9`, violeta `#5A3E9B`, aviso `#A8501C` (notas importantes).
- Tipografía: Atkinson Hyperlegible Next (una sola familia, jerarquía por peso).
- Estructura: cirugías agrupadas por día; cada día es una hoja blanca con pacientes separados por líneas (no tarjetas con sombra). Alineado a la izquierda.
- Evitar: etiquetas en mayúsculas, sombras genéricas, animaciones decorativas.
- Siempre: responsive, foco visible con teclado, contraste accesible.

## Decisiones (03/12/2026)
- Entrada principal: la PWA (app instalada en el iPhone) con carga por texto o dictado (micrófono del teclado).
- Bot de WhatsApp: postergado. Solo si la PWA no les funciona (más mantenimiento y dependencia de Meta).
- Avisos: email automático los miércoles (pg_cron + Resend) y botón "Enviar por WhatsApp" (link wa.me).
- Sin delete desde la app: se marca como cancelado.

## Pendiente
- Confirmar campos con las dermatólogas (nombre completo: sí; plazo de conservación: en stand-by).
- Policies de insert/update (Nico).
- Edge Function `interpretar` (texto → ficha con IA; clave en secrets) (Nico).
- Botones Operado / Cancelar / Enviar por WhatsApp.
- Campo de orden u horario dentro del día (a consultar con ellas).
- Fotos (tabla + bucket privado).
- Bot (WhatsApp 1 a 1 con API oficial o Telegram) que carga en Supabase con la secret key.
- Recordatorio el día anterior.
- Borrado automático.
