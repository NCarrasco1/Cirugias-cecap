# Cómo funciona Cirugías CECAP

Guía para entender todo lo que hay en este proyecto, sin depender de nadie.
Se actualiza cada vez que se agrega o cambia algo.

---

## 1. La foto completa

```
 Celular de la doctora                Internet                    Supabase (servidor)
┌────────────────────┐          ┌───────────────┐         ┌─────────────────────────────┐
│ index.html         │          │               │         │ Auth: ¿quién sos? (login)   │
│ styles.css         │ ───────► │  pedido HTTPS │ ──────► │ GRANT: ¿podés tocar la tabla?│
│ app.js             │ ◄─────── │  + tu sesión  │ ◄────── │ RLS: ¿qué filas podés ver?  │
└────────────────────┘          └───────────────┘         │ Tablas: equipo, cirugias    │
                                                          └─────────────────────────────┘
```

- La **página** (HTML + CSS + JS) solo sabe *mostrar*. No tiene datos guardados.
- Los **datos** viven en Supabase (una base de datos PostgreSQL con login incluido).
- Cuando la doctora entra, la página le pide los datos a Supabase **en nombre de ella**.
  Supabase revisa quién es y devuelve solo lo que ella tiene permitido ver.

Idea clave: **la seguridad está en el servidor, no en la página.** Cualquiera puede ver
el código de la página (F12), así que la página nunca puede ser la que decide quién ve qué.

---

## 2. Los tres archivos de la página

| Archivo | Qué es | Analogía |
|---|---|---|
| `index.html` | La **estructura**: qué elementos hay (títulos, formulario, botones, lista) | Los ladrillos y las paredes |
| `styles.css` | El **aspecto**: colores, tamaños, espacios, tipografía | La pintura y los muebles |
| `app.js` | El **comportamiento**: qué pasa cuando tocás algo, ir a buscar datos | La instalación eléctrica |

### 2.1 `index.html`

- `<head>`: información que no se ve.
  - `<meta name="viewport" ...>`: le dice al celular que use el ancho real de la pantalla.
    Sin esto, el celular muestra la página como si fuera una compu, chiquita.
  - Los `<link>` de Google Fonts cargan la tipografía. `preconnect` adelanta la conexión
    para que cargue más rápido.
  - `<link rel="stylesheet" href="styles.css">` conecta los estilos.
- `<body>`: lo que se ve. Tiene dos "pantallas":
  - `<section id="login">`: el formulario para entrar.
  - `<section id="panel" hidden>`: la lista de cirugías. Arranca **oculta** (`hidden`).
- `<script type="module" src="app.js">`: conecta el comportamiento.
  `type="module"` permite usar `import` (traer librerías). Por eso hace falta un
  servidor (Live Server): los módulos no funcionan abriendo el archivo con doble clic.

`id` vs `class`:
- `id="login"` → nombre **único** en la página. Lo usa JavaScript para encontrar un elemento.
- `class="paciente"` → nombre que **se repite** (hay muchos pacientes). Lo usa el CSS para darles estilo a todos juntos.

### 2.2 `app.js` — paso a paso

**a) Conectarse a Supabase**
```js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
```
- Trae la librería oficial de Supabase desde un CDN (un servidor público de librerías).
- `SUPABASE_KEY` es la **publishable key**: es pública a propósito. Identifica *al proyecto*,
  no da permisos. Los permisos los dan el login + las reglas.

**b) ¿Ya había sesión?**
```js
const { data: { session } } = await supabase.auth.getSession();
if (session) mostrarPanel();
```
- Cuando alguien se loguea, Supabase guarda un "token" (una credencial temporal) en el navegador.
- Al abrir la página, si ese token existe, va directo al panel.
- `await`: esperar la respuesta antes de seguir (porque consultar tarda unos milisegundos).

**c) Login**
- `addEventListener('submit', ...)`: "cuando se envíe el formulario, hacé esto".
- `evento.preventDefault()`: evita que el formulario recargue la página (comportamiento por defecto).
- `signInWithPassword({ email, password })`: manda email y contraseña a Supabase.
- Si hay `error`, muestra un mensaje **genérico** (seguridad: no decir si el email existe).

**d) Traer las cirugías**
```js
supabase.from('cirugias').select('*').eq('estado','pendiente').order('fecha_cirugia', { ascending: true })
```
Es lo mismo que este SQL:
```sql
select * from cirugias where estado = 'pendiente' order by fecha_cirugia asc;
```
No hay ningún filtro de seguridad acá: **RLS lo aplica en el servidor**.

**d.1) Traer también quién lo cargó (join)**
```js
.select('*, autora:equipo(nombre)')
```
- `cirugias.cargado_por` apunta a `equipo.user_id` (es una *foreign key*, la línea del diagrama).
- Supabase detecta esa relación y trae el nombre de la doctora en el mismo pedido.
- `autora:` es un alias: el dato llega como `c.autora.nombre`.
- En SQL sería un **join**:
```sql
select c.*, e.nombre as autora
from cirugias c
left join equipo e on e.user_id = c.cargado_por;
```
- RLS también aplica a `equipo`: por eso hizo falta la policy "equipo lee equipo".

**e) Agrupar por día**
Recorre los pacientes y arma un objeto así:
```
{ '2026-12-03': [Paciente Prueba, Roberto], '2026-12-10': [María] }
```
- `Object.entries(objeto)` lo convierte en pares `[fecha, lista]` para recorrerlos.
- Como los datos ya vienen ordenados por fecha, los grupos salen en orden.

**f) Dibujar en pantalla (`crearFila`)**
- `document.createElement('li')`: crea un elemento HTML desde JavaScript.
- `.className = 'paciente'`: le pone la clase para que el CSS lo estilice.
- `.textContent = ...`: le pone el texto. **Siempre `textContent`, nunca `innerHTML`** (ver XSS, sección 4).
- `.append(...)`: mete elementos dentro de otro.

**g) Formatear para Argentina**
- `formatearDia('2026-12-03')` → `'Jueves, 3 de diciembre'`.
  - Trampa: `new Date('2026-12-03')` se interpreta en hora UTC (Londres). En Argentina (UTC−3)
    eso es el 2 de diciembre a las 21 h → mostraría **el día anterior**. Por eso se arma
    `new Date(año, mes - 1, día)` en hora local. (`mes - 1` porque en JS enero = 0.)
- `formatearCm(1.5)` → `'1,5'` con `toLocaleString('es-AR')`.

**h) Salir**
- `signOut()` borra la sesión.
- Se limpia la lista (`replaceChildren()`) para que no queden datos en pantalla.

**Funciones:** cada función hace una sola cosa (`mostrarPanel`, `cargarCirugias`, `crearFila`,
`formatearDia`, `formatearCm`). Así el código se lee y se arregla más fácil.
Una función declarada *dentro* de otra solo existe ahí adentro (*scope*). Ese fue el bug
de la sesión que no cargaba al recargar.

### 2.3 `styles.css` — los conceptos

**Variables (sección 1)**
```css
:root { --violeta: #5A3E9B; }
color: var(--violeta);
```
Cada color se define una vez. Si hay que cambiarlo, se cambia en un solo lugar.

**Reglas generales (sección 2)**
- `box-sizing: border-box`: el ancho de un elemento incluye su relleno (padding).
  Sin esto, un input al 100% + padding se sale de la pantalla.
- `[hidden] { display: none !important; }`: asegura que lo oculto siga oculto aunque otra
  regla le dé `display`. Importante: no queremos que el panel con datos aparezca por error.
- `rem`: unidad relativa al tamaño de letra del navegador. Si la doctora agranda la letra
  del celular, todo escala.

**Flexbox** (login, encabezado)
- `display: flex`: pone los hijos en fila (o en columna con `flex-direction: column`).
- `justify-content: space-between`: separa al máximo (título a la izquierda, "Salir" a la derecha).
- `align-items: center`: centra verticalmente.
- `gap`: espacio entre los hijos.

**Grid** (cada paciente)
```
grid-template-columns: 1fr auto;
┌──────────────────────────┬────────┐
│ Nombre, edad             │        │
│ Diagnóstico              │ (1,5)  │  ← grid-row: 1 / span 3
│ Ubicación                │        │
├──────────────────────────┴────────┤
│ Notas (grid-column: 1 / -1)       │  ← ocupa las dos columnas
└───────────────────────────────────┘
```
- `1fr` = "todo el espacio que sobre". `auto` = "lo justo para el contenido".
- `grid-row: 1 / span 3`: el círculo ocupa el alto de 3 filas.
- `grid-column: 1 / -1`: de la primera a la última columna.

**El círculo violeta**
- `aspect-ratio: 1` → cuadrado. `border-radius: 50%` → círculo. `dashed` → punteado
  (como el trazo del marcador quirúrgico).

**Selectores**
- `.paciente + .paciente`: "un paciente que viene después de otro paciente".
  Así la línea separadora va *entre* pacientes y no arriba del primero.
- **Especificidad**: cuando dos reglas chocan, gana la más específica.
  `.paciente p` (clase + etiqueta) le gana a `.paciente-notas` (solo clase).
  Por eso las notas usan `.paciente .paciente-notas` (dos clases). Si un estilo
  "no anda", muchas veces es esto. Se ve en F12 → Elements → Styles (las tachadas perdieron).

**Media query** (sección 7)
```css
@media (max-width: 380px) { ... }
```
Reglas que solo se aplican en pantallas angostas (celulares chicos).

**Accesibilidad**
- `:focus-visible`: el borde violeta al navegar con teclado. Nunca se borra.
- `aria-label` en el círculo: un lector de pantalla dice "Lesión de 1,5 centímetros".
- Tipografía Atkinson Hyperlegible: diseñada para distinguir letras parecidas (1/l, 0/O).

---

## 3. La base de datos (Supabase / PostgreSQL)

Scripts guardados en el SQL Editor de Supabase: `01_tabla_equipo`, `02_tabla_cirugias`,
`03_reglas_acceso`, `04_auditoria_reglas`, `05_permisos`.

- **`equipo`**: la lista de quiénes pueden ver datos. Cada fila apunta a un usuario de `auth.users`.
- **`cirugias`**: un paciente por fila. `id` es `uuid` (aleatorio, no adivinable).
  Los `check` hacen que la base rechace datos absurdos.
- **`es_del_equipo()`**: el "guardia". Responde si el usuario actual está en `equipo`.
  - `security definer`: corre con permisos del creador (si no, no podría leer `equipo`, que también está protegida).
  - `set search_path = ''`: obliga a nombres completos; evita que alguien la engañe con una tabla falsa.

### Las capas de seguridad (defensa en profundidad)
| Capa | Pregunta | Dónde |
|---|---|---|
| Registro cerrado | ¿Cualquiera puede crearse cuenta? → No | Authentication |
| Login | ¿Quién sos? | Supabase Auth |
| GRANT | ¿Tu rol puede tocar esta tabla? (`anon`: no) | Permisos de Postgres |
| RLS + policy | ¿Qué filas podés ver? (solo si estás en `equipo`) | Reglas por fila |

Tests hechos: anon → *permission denied*; logueado fuera del equipo → 0 filas; logueado en el equipo → ve los datos.

Roles:
- `postgres`: superusuario, **saltea RLS**. Es el del SQL Editor.
- `anon`: visitante sin login.
- `authenticated`: alguien logueado.
- La **secret key** (la del bot) también saltea RLS → solo en el servidor, nunca en la página ni en GitHub.

---

## 4. Seguridad en la página

- **XSS (Cross-Site Scripting)**: si un texto con código (ej. `<img onerror=...>`) se mete con
  `innerHTML`, el navegador lo *ejecuta*. Con `textContent` se muestra como texto plano.
  Los datos van a venir de mensajes de WhatsApp → texto que no controlamos → siempre `textContent`.
  (Test hecho: el código malicioso apareció como texto y no pintó el fondo de rojo.)
- **Errores genéricos** en el login.
- **Limpiar pantalla** al salir.
- **Claves**: publishable en la página (pública), secret solo en el servidor del bot.

---

## 5. Glosario rápido

- **PWA**: página web instalable como app.
- **Edge Function**: una función que corre en los servidores de Supabase (para cosas que no pueden ir en la página, como claves secretas).
- **`using` / `with check`**: en una policy, `using` filtra qué filas existentes podés tocar; `with check` valida cómo queda la fila después de escribir.

- **API**: la "ventanilla" por la que un programa le pide cosas a otro.
- **CDN**: servidor público desde donde se descargan librerías.
- **Token / sesión**: credencial temporal que prueba que ya te logueaste.
- **UTC**: hora universal. Las fechas se guardan en UTC y se muestran en hora local.
- **RLS**: Row Level Security, reglas por fila en la base.
- **Policy**: una regla de RLS.
- **GRANT**: dar permiso a un rol sobre una tabla.
- **XSS**: inyectar código en una página a través de datos.
- **Mínimo privilegio**: cada uno tiene solo los permisos que necesita.

---

## 6. La app en el celular (PWA)

Una **PWA** (*Progressive Web App*) es una página web que se puede "instalar" como app.
No pasa por la App Store: en el iPhone se abre el link en Safari → **Compartir → Agregar a pantalla de inicio**.

Qué la hace instalable:
- **`manifest.json`**: la "ficha" de la app: nombre (`short_name` es el que va debajo del ícono),
  colores, ícono y `display: "standalone"` (se abre sin barra de direcciones, como una app).
- **Íconos** en `icons/`: 192 y 512 px para Android, y `apple-touch-icon.png` (180 px) para iPhone.
- **Etiquetas `<meta>` de Apple** en el `<head>`: título bajo el ícono y estilo de la barra de estado.
- **`viewport-fit=cover` + `env(safe-area-inset-*)`**: en iPhones con isla o barra de inicio,
  el CSS agrega el margen justo para que nada quede tapado.

Detalles:
- Cuando se sube un cambio a GitHub, la app se actualiza sola (es la misma página).
- La app instalada guarda su sesión aparte de Safari: la primera vez hay que iniciar sesión adentro de la app.
- No usamos *service worker* (el componente que permite funcionar sin internet). Para esta app no hace falta,
  y evita problemas de versiones viejas guardadas en caché.

## 7. Cargar un paciente (texto o dictado)

Flujo en tres pasos:

```
"Nuevo paciente" → 1. Texto libre / dictado → 2. Ficha para revisar → Guardar
                         │                         ▲
                         └── Edge Function ────────┘
                             "interpretar" (IA)
```

1. **Texto libre**: la doctora escribe, o dicta con el **micrófono del teclado del iPhone**
   (el teléfono transcribe solo; no tuvimos que programar audio).
2. **Armar ficha**: la página manda el texto a una *Edge Function* de Supabase llamada `interpretar`,
   que usa IA para separar nombre, edad, diagnóstico, tamaño, ubicación, fecha y notas.
   También se le manda la **fecha de hoy** para que entienda "el jueves 10".
   - Si la función falla o todavía no existe, la página igual muestra la ficha **vacía para completar a mano**.
     Nunca se queda trabada.
3. **Revisar y guardar**: la ficha siempre se muestra antes de guardar. La IA puede equivocarse
   ("1,5" vs "15"); la persona confirma.

Al guardar:
```js
supabase.from('cirugias').insert({ ..., cargado_por: session.user.id })
```
- Es un `insert` común, pero **la base vuelve a controlar todo** con las policies de escritura:
  que seas del equipo y que `cargado_por` sea tu propio usuario (no podés cargar a nombre de otra).
- Si RLS rechaza, Postgres devuelve el código `42501` y la página muestra "no tenés permiso".

Detalles de código:
- `$ = (id) => document.getElementById(id)`: un atajo para no escribir lo mismo cada vez.
- `mostrarVista('panel' | 'login' | 'nuevo')`: muestra una pantalla y oculta las otras.
- `aEntero`, `aDecimal`, `textoONull`: convierten lo que se escribe en un formulario (siempre texto)
  al tipo de dato de la base. `aDecimal('1,5')` acepta coma argentina → `1.5`.
  Un campo vacío se guarda como `null` (sin dato), no como texto vacío.
- El botón se deshabilita mientras guarda (`disabled`) para evitar cargar el mismo paciente dos veces
  con un doble toque.

Seguridad y privacidad en la carga:
- `autocomplete="off"` en la ficha: el navegador no guarda nombres ni diagnósticos para sugerirlos después.
- Los datos que vienen de la IA se ponen en los campos con `.value` (texto plano), nunca como HTML.
- El texto original se muestra con `textContent`.
- **No se puede borrar** desde la app: para sacar a alguien de la lista se lo marca como cancelado (próximo paso).

## 8. Operado, cancelar, editar y cambiar contraseña

**Operado / Cancelar cirugía**
```js
supabase.from('cirugias').update({ estado: 'operado' }).eq('id', c.id)
```
- Es un `update` de una sola columna, de una sola fila (`.eq('id', ...)` = `where id = ...`).
- **No se borra nada**: cambia el `estado`, y como la lista solo muestra `pendiente`, el paciente sale de la vista.
- Antes pregunta con `confirm(...)` (la ventanita nativa del celular).
- Después aparece un aviso con **Deshacer** durante 7 segundos: vuelve el estado a `pendiente`.
  Es más amable que pedir confirmaciones dobles: el error se arregla con un toque.

**Editar**
- Reusa la misma ficha de "Nuevo paciente", pero completa con los datos actuales.
- La variable `idEditando` dice en qué modo está: `null` = nuevo (`insert`), con un id = editar (`update`).
- Al editar no se manda `cargado_por`: quién lo cargó no cambia.

**Cambiar contraseña**
```js
supabase.auth.updateUser({ password: nueva })
```
- Supabase cambia la contraseña de quien está logueado (no hay forma de cambiar la de otra persona).
- Se pide dos veces para evitar errores de tipeo, y mínimo 8 caracteres.
- `autocomplete="new-password"`: el celular ofrece generar y guardar una contraseña segura.

**Accesibilidad**
- Cada botón tiene `aria-label` con el nombre del paciente ("Marcar a Juan Pérez como operado"),
  porque para un lector de pantalla tres botones "Operado" iguales no dicen de quién son.

**Privilegios por columna (seguridad en la base)**
La policy de `update` decide *qué filas* se pueden editar. Con `grant update (columnas...)`
se decide además *qué columnas*: así nadie puede cambiar `cargado_por` ni `creado_en`,
ni siquiera llamando a la API a mano.

## 9. Historial

- Link "Ver operados y cancelados" al final de la lista.
- Misma consulta que la lista, pero al revés:
  ```js
  .neq('estado', 'pendiente')                                  // where estado <> 'pendiente'
  .order('fecha_cirugia', { ascending: false, nullsFirst: false }) // más reciente primero, sin fecha al final
  .limit(200)                                                  // no traer miles de filas de golpe
  ```
- **Reutilizar código**: la agrupación por día se sacó a una función propia, `dibujarPorDia(contenedor, data, modo)`,
  que usan la lista y el historial. `modo` decide qué botones lleva cada paciente:
  en la lista, Operado / Editar / Cancelar; en el historial, "Volver a pendiente".
- Nada se borra: el historial crece hasta que se defina el plazo de conservación con las doctoras
  (después, borrado automático con `pg_cron`).

## 10. PDF del día para la secretaria

- Cada día de la lista tiene un botón **PDF** (los "Sin fecha" no, porque no hay quirófano que organizar).
  Como no operan todos los jueves, se descarga **por día de cirugía**, no por semana.
- El PDF se arma **en el celular**, sin servidor, con dos librerías:
  - **jsPDF**: crea el documento (A4 apaisado, título, fecha de generación).
  - **jspdf-autotable**: arma la tabla (paciente, edad, diagnóstico, tamaño, ubicación, notas, quién lo cargó).
- **`import()` dinámico + precarga**: las librerías no se bajan al abrir la app, sino en segundo plano
  cuando aparece el panel (`precargarPDF`). Así la app abre rápido y, al tocar PDF, el archivo sale al instante.
  Esto importa en el iPhone: el menú "Compartir" solo se abre si se llama enseguida después del toque.
- **`navigator.share({ files })`**: abre el menú Compartir del celular (WhatsApp, Mail, Archivos).
  Solo en pantallas táctiles: `matchMedia('(pointer: coarse)')` es verdadero cuando se usa el dedo y no el mouse.
  En la PC se descarga directo con `doc.save(...)` (Windows también tiene "Compartir", pero ahí no sirve tanto).
- **Privacidad**: el pie de cada página recuerda que tiene datos de pacientes.
  El archivo, una vez descargado, ya no está protegido por la base: mandarlo por un chat privado
  y que no queden copias de más.

## 11. Caché y versiones

GitHub Pages le dice al navegador que guarde los archivos unos minutos. Si se sube un `app.js` nuevo,
el celular puede seguir usando el viejo un rato.
Solución: en `index.html` los archivos se piden con una versión, `app.js?v=4`, `styles.css?v=4`.
Para el navegador, `?v=5` es otro archivo, así que lo baja de nuevo.
**Regla: cada vez que cambies `app.js` o `styles.css`, subí el número en `index.html`.**

**Bug encontrado al probar:** `let librosPDF` estaba declarada más abajo en el archivo, pero al arrancar,
si hay sesión, `mostrarPanel()` ya la usaba. Con `let`/`const`, la variable **no existe hasta que se ejecuta
su línea** (se llama *temporal dead zone*), y JavaScript tira *"Cannot access before initialization"*.
Las funciones (`function ...`) no tienen ese problema porque se "suben" al principio (*hoisting*).
Solución: todas las variables de estado van arriba de todo en `app.js`.

## 12. Datos completos del paciente

Basado en cómo anotan hoy las doctoras, se agregaron 7 columnas (SQL `08_campos_paciente`):
`hora`, `procedimiento` (tipo de cirugía), `paciente_dni`, `paciente_nacimiento`,
`paciente_telefono`, `paciente_email`, `obra_social`.

**En la base**
- `alter table ... add column`: agrega columnas sin perder datos (las filas viejas quedan con `null`).
- El DNI y el teléfono son `text`: no se hacen cuentas con ellos y no se pierden ceros.
- `check (paciente_dni ~ '^\d{7,8}$')`: la base exige 7 u 8 dígitos, sin puntos (expresión regular).
- Como el `update` se da **por columna** (paso 07), las columnas nuevas arrancaron sin permiso de edición
  y hubo que habilitarlas (`grant update (...)`). Mínimo privilegio: nada se abre solo.
- Auditoría: `information_schema.columns` (qué columnas hay) y `information_schema.column_privileges`
  (quién puede editar cada una). Guardado como `09_auditoria_permisos`.

**En la app**
- La ficha se divide en dos grupos con `<fieldset>` + `<legend>`: **Paciente** y **Cirugía**
  (también ayuda a los lectores de pantalla).
- **Edad automática**: al elegir la fecha de nacimiento, `calcularEdad()` completa la edad
  (resta los años y, si todavía no cumplió en el año, resta uno más). Se puede corregir a mano.
- **DNI**: se acepta con o sin puntos; `soloDigitos()` los saca antes de guardar.
  La app valida 7 u 8 números para mostrar un mensaje claro; la base lo vuelve a controlar igual.
- **Tipo de cirugía** con `<datalist>`: sugiere "Cirugía de Mohs" pero deja escribir otra cosa.
- **Hora**: la lista se ordena por fecha y después por hora (`.order(...).order('hora')`).
- En la lista: la hora arriba del nombre, y una línea con tipo de cirugía, obra social, DNI y teléfono.
  El teléfono es un link `tel:` (tocándolo, el celular llama).
- En el PDF: Hora, Paciente (nombre, DNI, nacimiento y edad en la misma celda), Contacto (teléfono y mail),
  Obra social, Cirugía, Diagnóstico, Ubicación, Tamaño, Notas y quién lo cargó.
- `formatearFechaCorta('1980-08-01')` → `01/08/1980` separando el texto, sin `new Date`,
  para evitar el problema de la zona horaria (sección 2.2 g).

## 13. Validación de la ficha (errores en rojo)

Antes: si un dato estaba mal, el aviso aparecía arriba de todo (fuera de la vista) o salía el cartelito
del navegador, que en el celular casi no se ve.

Ahora:
- `novalidate` en el `<form>`: apaga los cartelitos del navegador; los errores los maneja la app.
- `REGLAS`: un objeto con una función por campo. Recibe lo escrito y devuelve `''` (bien) o el mensaje de error.
  Ejemplos: DNI solo números y 7 u 8 dígitos; edad entre 0 y 120; mail con forma de mail;
  nacimiento no puede ser futuro; tamaño con hasta un decimal.
- `marcarCampo(input, mensaje)`: pone borde rojo y el mensaje debajo del campo, o los saca.
  - `aria-invalid="true"`: le dice al navegador (y al lector de pantalla) que el campo está mal.
    El CSS usa ese mismo atributo para pintarlo: `input[aria-invalid="true"]`.
  - `aria-describedby`: el lector de pantalla lee el mensaje de error al llegar al campo.
- Cuándo se revisa:
  - Al **salir** de un campo (`focusout`).
  - Mientras se **corrige** un campo que estaba en rojo (`input`): el rojo se va apenas queda bien.
  - Al tocar **Guardar**: se revisan todos, se marca cada error y la pantalla va al primero (`scrollIntoView`).
- **Dos capas**: la app avisa rápido y claro; la base (con sus `check`) igual rechaza lo inválido
  si alguien saltea la app. Nunca se confía solo en lo que valida la página.
- Expresiones regulares usadas: `\d` = un dígito, `{7,8}` = entre 7 y 8 veces, `^...$` = de principio a fin,
  `[^\s@]+` = uno o más caracteres que no sean espacio ni @.

## 14. Interruptor de la IA (`IA_ACTIVA`)

Mientras la IA que arma la ficha no exista, mostrar "dictá todo y tocá Armar ficha" confundía:
parecía que la app no andaba.

- En `app.js` hay una constante: `const IA_ACTIVA = false;`.
- Con `false`: "Nuevo paciente" abre **directo la ficha**. Arriba hay una ayuda:
  se puede dictar **campo por campo** con el micrófono del teclado (eso funciona sin IA).
- Con `true`: "Nuevo paciente" abre primero el texto libre, y en la ficha aparece
  el botón "Dictar o pegar todo junto".
- Esto se llama *feature flag* (interruptor de funcionalidad): el código de la función nueva
  ya está, pero apagado. Se prende cambiando una línea cuando esté lista, sin tocar el resto.

