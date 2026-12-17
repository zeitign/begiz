# Arquitectura

App personal para guardar webs de inspiración: enlace, título propio, imagen, notas, tags y colecciones.
Requisitos, plan de arquitectura inicial, explicación de los procesos (instantánea del 1-oct-2026) y
plan de despliegue (14-oct-2026), hoja de ruta de producto (2-nov-2026), plan del Vault anidado
(20-nov-2026) y su cierre (10-dic-2026) en `begiz-proyecto.pdf`, que se genera desde `docs/begiz-proyecto/`.

## Decisiones

| Tema | Decisión | Motivo |
|---|---|---|
| Front | Vue 3 + Vite + TypeScript, SPA | Herramienta privada tras login: no necesita SSR ni SEO. |
| Estilo | Brutalista (rediseño aparcado): todo el texto en Geist Mono, línea fina, celdas y sombra dura, con los colores en variables CSS y tema claro/oscuro. Lo siguen el login, la página de error, la pantalla de carga, la cabecera, el mosaico y Collections | El rediseño se retoma cuando se vea cómo funciona la división entre Mosaic y Vault. Cada pantalla lleva una propuesta previa en el lienzo de diseño; con las variables, cambiar la paleta solo cambia valores. |
| Backend | Node + Hono + Drizzle | Mismo lenguaje que el front; el cliente `hc` de Hono tipa las llamadas del front sin duplicar tipos. |
| Base de datos | PostgreSQL en Supabase | Relacional (tags y colecciones son muchos a muchos); `pg_trgm` para buscar por título. |
| Login | Supabase Auth (email + contraseña, registro público desactivado) | Cuentas creadas a mano en Supabase (de momento, la usuaria y su compañera). Cada cuenta ve solo sus datos. La API valida el JWT de Supabase. |
| Imágenes | Disco local en desarrollo; Supabase Storage en la etapa gratuita y otro almacén compatible con S3 cuando crezca | Mismo código (interfaz `Storage`, compatible con S3): cambiar de proveedor es cambiar la configuración. |
| Vista previa (v1) | Imagen subida a mano → `og:image` de la página → tarjeta con favicon y dominio | La captura automática se deja para la v2. |
| Validación | Zod, en `packages/shared` | Los mismos esquemas en el front, la API y la futura extensión. |

## Estructura

```
apps/
  api/        Hono + Drizzle. Rutas en src/routes, migraciones en drizzle/
  web/        Vue 3 + Vite. Vistas en src/views, componentes en src/components
packages/
  shared/     Esquemas Zod y utilidades comunes
```

## Flujo de datos

```
Vue ── supabase-js (solo login) ──► Supabase Auth ──► JWT
 │
 └── cliente hc de Hono + "Authorization: Bearer <JWT>" ──► API /api/*
                                                             │ valida el JWT (JWKS de Supabase)
                                                             ├─► Postgres (Supabase)
                                                             └─► Storage (disco / S3)
```

El front **nunca** lee la base de datos directamente: toda la lógica está en la API, que también usará la futura extensión.

## Modelo de datos

```
webs            id, user_id, url, title, notes, preview_key, preview_source ('manual'|'og'),
                full_key, site_title, favicon_url, sort_position, created_at, updated_at
tags            id, user_id, name                  (único por usuaria, normalizado en minúsculas)
web_tags        web_id, tag_id
collections     id, user_id, name, description     (nombre único por usuaria)
collection_webs collection_id, web_id
vault_folders   id, user_id, parent_id, name, icon, grid_cell, sort_position, created_at (parent_id null = categoría;
                grid_cell = casilla colocada a mano, null hasta entonces; sort_position = orden propio de la lista)
vault_links     id, user_id, folder_id, url, title, favicon_url, sort_position, created_at, updated_at   (folder_id obligatorio)
vault_tags      id, user_id, name                  (único por usuaria, aparte de los del mosaico)
vault_link_tags link_id, tag_id
vault_preferences user_id, order, direction, view, updated_at (orden y vista del Vault; sin fila, por nombre y en tapiz)
```

- `user_id` es el id de `auth.users` de Supabase. No es clave foránea, para no atar el esquema a Supabase.
- `preview_key` es la miniatura WebP del mosaico (800 px de ancho, recortada por arriba a 1200 px).
  `full_key` es la imagen original subida a mano, que puede ser una captura de página completa.
- Los tags sin webs se borran solos.
- `notes` (migración `0010`, 17-dic-2026) es HTML con solo párrafos, negrita, cursiva y subrayado
  (`<p>`, `<strong>`, `<em>`, `<u>`), escrito con el editor Tiptap del front (`NotesEditor.vue`). La
  migración pasó las notas de texto plano a ese formato: escapadas y una línea por párrafo. El HTML
  nunca se inyecta: `NotesText.vue` lo lee con `DOMParser` y reconstruye solo esas cuatro etiquetas,
  sin atributos, así que una nota no puede colar código. El límite sube a 20 000 caracteres para dejar
  sitio a las etiquetas.
- Filtrar por varios tags devuelve las webs que tienen **alguno** (O).
- Vault: **folders anidados** (fase A del plan del 20-nov). Las categorías son los folders sin `parent_id`;
  por debajo, los folders anidan a cualquier profundidad, y cada uno, categorías incluidas, puede
  tener enlaces y subfolders a la vez, como en un navegador (decidido el 4-dic-2026; antes las
  categorías solo tenían folders). Un enlace nunca queda suelto fuera de un folder. Lo exige la API al crear, editar y mover: un folder no puede
  ir dentro de sí mismo ni de sus subfolders (lo comprueba una consulta recursiva por sus
  antepasados), ni hacerse categoría si tiene enlaces. `folder_id` es obligatorio en la base de datos
  (migración `0006`): no hay enlaces sueltos.
- Vault (migración `0004`): borrar un folder borra en cascada sus subfolders y sus enlaces; los
  tags del Vault sin enlaces también se borran solos. Folders y enlaces se ordenan por nombre.
- `icon` (migración `0005`) guarda el nombre de un icono de Phosphor elegido en el front; `null` es el
  icono por defecto. La API solo comprueba que tenga forma de nombre (`book-open`).
- `favicon_url` se lee de la página al guardar un enlace a mano (y otra vez si cambia la URL). Si la
  página no responde, el enlace se guarda sin favicon y el front muestra la inicial. Importar no lo lee,
  para no visitar cada web.
- `sort_position` del Vault (migración `0009`): el orden propio de la lista, por grupos de hermanos (los
  folders de un mismo folder, las categorías, los enlaces de un folder). Misma técnica que el mosaico
  (`lib/sort-positions.ts`, que comparten los tres); la migración los colocó por nombre. Lo nuevo y lo
  que se mueve a otro folder va al final, como en los marcadores del navegador.
- `sort_position` guarda el orden propio del mosaico (migración `0003`). Es un número decimal con
  huecos de 1024: mover una web solo cambia su posición, que pasa a estar entre la de sus vecinas. Si
  el hueco se agota, se reparten de nuevo todas las posiciones de la usuaria. Las webs nuevas van
  primero.

## API

Todas las rutas van bajo `/api` y exigen sesión.

| Método | Ruta | |
|---|---|---|
| GET | `/webs?search=&tags=a,b&collection=&sort=&direction=` | Mosaico con filtros (`collection` lo usa la página de cada colección). `sort`: `custom` (por defecto), `date` o `title`; `direction`: `asc` o `desc` (el orden propio no se invierte) |
| POST | `/webs` | Crear. Lee título, favicon y `og:image` de la página (`usePageImage: false` para no descargar la imagen) |
| GET / PATCH / DELETE | `/webs/:id` | Detalle, edición (incluye tags y colecciones), borrado |
| PUT / DELETE | `/webs/:id/preview` | Subir imagen propia (multipart, campo `image`) y quitar la imagen (borra sus archivos) |
| GET | `/webs/page-image?url=` | Miniatura WebP de la imagen propia (`og:image`) de una página, para verla en Save web antes de guardar. No se guarda: al guardar se vuelve a descargar. 404 con el motivo si la página no tiene o no se puede leer |
| PUT | `/webs/:id/position` | Mover en el orden propio: `{ afterWebId }` (o `null` para ponerla la primera) |
| GET / POST | `/collections` | Listar (con contador y `coverWebs`, las cuatro primeras webs en el orden propio, para la portada) y crear |
| PATCH / DELETE | `/collections/:id` | Renombrar y borrar (las webs no se borran) |
| GET | `/tags` | Tags en uso con contador, ordenados por uso |
| GET / POST | `/vault/folders` | Todos los folders en lista plana (`parentId`, `icon` y `linkCount` propio; el front monta el árbol) y crear (sin `parentId`, una categoría; con él, un folder dentro de ese folder, de cualquier nivel) |
| PATCH / DELETE | `/vault/folders/:id` | Renombrar, cambiar el icono o mover (`parentId`: a cualquier folder salvo él mismo o sus subfolders) y borrar con todo su contenido |
| GET / POST | `/vault/links?folder=&search=` | Enlaces de un folder (sin `folder`, todo el Vault). `search` busca en título y URL. Al crear, `folderId` es obligatorio y tiene que ser un folder, no una categoría |
| GET / PATCH / DELETE | `/vault/links/:id` | Detalle, edición (incluye tags y folder) y borrado |
| POST | `/vault/move` | Mover lo que hay en la bandeja de la lista (folders y enlaces juntos) a un folder: `{ folderIds, linkIds, folderId }`; con `folderId: null`, los folders pasan a ser categorías, con sus enlaces (los enlaces no pueden ir ahí: quedarían sueltos). Todo o nada: si algo no existe o no puede ir ahí, no se mueve nada. Lo que ya está en el destino conserva su sitio; el resto va al final |
| POST | `/vault/delete` | Borrar lo que hay en la bandeja: `{ folderIds, linkIds }`, los folders con todo su contenido. Todo o nada |
| PUT | `/vault/folders/:id/position` | Mover un folder entre sus hermanos en el orden propio de la lista: `{ afterFolderId }` (o `null` para ponerlo el primero; tiene que ser un hermano) |
| PUT | `/vault/links/:id/position` | Mover un enlace dentro de su folder en el orden propio de la lista: `{ afterLinkId }` (o `null`) |
| GET | `/vault/export` | El archivo de marcadores (HTML de Netscape) con todo el Vault y una carpeta `Mosaic` con las webs del mosaico; el front lo descarga con la fecha del día |
| PUT | `/vault/folders/grid` | Colocar a mano los cuadros de una rejilla: `{ cells: [{ folderId, gridCell }] }`, todos del mismo nivel y sin repetir casilla |
| GET / PUT | `/vault/preferences` | Orden y vista del Vault: `{ order: random \| name \| date \| custom, direction, view: tiles \| list }`. Sin guardar, por nombre y en tapiz (`view`, migración `0008`) |
| GET | `/vault/tags` | Tags del Vault en uso con contador |

## Front

- **Estado**: los filtros y el orden del mosaico viven en la URL; los datos, en la caché de TanStack
  Query. No hay Pinia.
- **Cabecera** (`AppHeader.vue`): una barra flotante con el logo de Begiz en el centro, Mosaic a la
  izquierda y Vault a la derecha (el espacio de cada ruta está en `meta.space`). Cada espacio es una
  píldora con un `+` pegado por fuera; el actual va relleno y su menú (`Save web` y `Collections` en
  Mosaic, `Save web` en Vault) se despliega hacia fuera; el `+` se convierte en `×` para plegarlo.
  El logo es un PNG usado como máscara, así que se pinta con el color del tema. Tema y `Sign out`
  van aparte, en la esquina superior derecha. En el móvil el menú cae bajo la barra.
- **Vault** (`VaultView.vue`, cargada aparte para que el mosaico no descargue nada suyo): el inicio
  es una rejilla dispersa de categorías (`VaultTileGrid.vue`), con la presentación en la primera
  celda (solo en el inicio). `+ New category` abre al lado una tarjeta doble con el nombre y el icono
  dentro (`VaultNewCategoryCard.vue`); al crearla se contrae al tamaño de una tarjeta. Al abrir una, la presentación se desvanece y el cuadro se desliza a la
  esquina y, sin perder su borde, de él salen las líneas de un marco que llena la pantalla, con la esquina de arriba a la izquierda recta
  y las demás redondeadas (`VaultCategoryPanel.vue`, `?category=`): la categoría queda en una columna
  estrecha (debajo de la tarjeta, volver, editar y cerrar en una fila y, bajo ella, `New folder`, que abre
  una carpeta vacía con su editor para darle nombre e icono: `VaultNewFolderPanel.vue`), y
  sus folders en rejilla a su lado. Un folder se abre
  igual dentro del marco (`VaultFolderPanel.vue`, `&folder=`) y siempre hay una de las dos columnas
  plegada en una tira con su icono y su nombre en vertical (al principio, la categoría; pulsar una tira
  la despliega y pliega la otra; `VaultFoldStrip.vue`): otra columna estrecha y, a la derecha,
  sus enlaces (`VaultLinkRow.vue`): favicon o inicial, título grande seguido de la URL, editar (en la
  misma fila) y borrar, separados por espacio y no por líneas. El movimiento sale de
  `lib/useTileExpansion.ts`. Cada cuadro lleva nombre, recuento e icono de
  Phosphor (peso fill, como fuente). El desplegable `Order` (el mismo del mosaico) elige cómo se
  colocan, en el inicio y dentro de las categorías, y se guarda en la cuenta (`lib/vaultLayout.ts`):
  por nombre o fecha ocupan las mismas celdas de cada bloque de 15; al azar, celdas distintas cada vez
  que se entra; a mano, la casilla donde se suelta cada uno al arrastrarlo (sobre otro, se
  intercambian; los nunca colocados van a las celdas libres del patrón). El front pide todos los folders y enlaces una vez (`lib/vaultTree.ts`), así el buscador
  filtra al escribir: mientras se busca, solo quedan los cuadros que coinciden, en orden y
  seguidos, sin los huecos de la rejilla dispersa. Editar cambia nombre
  e icono, con un selector que busca entre los ~1.500 de la librería (el catálogo se descarga al
  abrir el editor), y borra con el recuento de lo que contiene. `Save web` (`/vault/new`,
  `VaultNewLinkView.vue`): casi centrado (columnas 2–5 y 7–11 de la retícula, más bajo cuanto más
  alta es la ventana); a la izquierda el título y una leyenda de cómo guarda el Vault; a la
  derecha una hoja cuya sombra dura se dibuja con el rayado del header (como la del panel de los
  filtros), con tres secciones numeradas sin líneas entre ellas (01 URL, 02 Title, 03 Folder) y al pie
  solo el botón `Save` (y el error, si lo hay). El folder se elige como en un
  selector: cerrado es un campo subrayado como los otros; al pulsarlo, ese campo pasa a ser la
  cabecera de una caja con borde y el árbol del Vault se despliega dentro, en una sola pieza
  (`VaultFolderTree.vue`, el mismo de la bandeja); al elegir, se recoge. Lleva `Add folder` en cada fila y
  `+ New category` al pie; lo recién creado queda elegido. Las categorías encabezan su rama pero no
  se pueden elegir: su nombre las despliega, como la flecha, y no llevan nota. Si aún no hay ningún folder donde guardar, la sección es un aviso con rayas que
  guía en dos pasos: crear la categoría y, después, su primer folder. Al guardar vuelve al folder en
  la vista elegida. Crear un folder en cualquier sitio (lista, árbol, aviso) usa
  `VaultNewFolderForm.vue`.
- **Vista de lista del Vault** (`VaultList.vue`, fase B): el interruptor `Tiles | List`, junto a
  `Order`, guarda la vista en la cuenta. La lista muestra un nivel cada vez (el folder va en la URL,
  `?in=`): migas con `Up` en la primera columna y el recorrido desde la tercera, el título grande
  con los recuentos totales, y debajo, sin etiquetas, primero los folders y después los enlaces.
  Retícula de 12 columnas (nombre 1–8, recuentos o ruta 9–11, acciones 12) y jerarquía por tamaño
  y peso, sin líneas: solo el borde de la tarjeta y los botones `New folder`, `New category` y
  `New link` (dentro de cualquier categoría o folder). Buscar lista
  coincidencias de todo el Vault con su ruta. Crear un folder es un campo en la propia lista, sin
  icono (se elige luego en el tapiz). Editar y borrar enlaces sale de `lib/useVaultLinkActions.ts`,
  que comparten las filas del tapiz y de la lista; los favicons se ven igual en las dos (32 px, en los colores del tema y con los suyos al pasar el ratón; sin favicon, un bloque relleno con la inicial). Alineación óptica (`lib/opticalAlign.ts`, directiva `v-optical-align`): el título y los nombres de carpeta se desplazan lo que mide el hueco de su primera letra, para que el trazo, y no la caja de la letra, caiga en la línea de la retícula junto a la flecha de `Up`, los recuentos y los favicons. `Order` también ordena la lista (folders,
  enlaces y resultados): por nombre o fecha, en los dos sentidos, o a mano arrastrando las filas, como
  en el mosaico (folders y enlaces cada uno en su grupo; los folders, siempre primero). Con el orden a mano, el título (nombre del folder o del
  enlace) se pulsa para abrirlo y el resto de la fila es el asa para arrastrar. Al pasar el ratón,
  nombres, títulos y migas se invierten (fondo del color del texto), como las celdas de la app;
  los títulos de enlace del tapiz, igual. En la lista no
  hay orden al azar: si el tapiz lo tiene, la lista va por nombre. Buscando con el orden a mano, los
  resultados siguen el árbol, porque las posiciones solo comparan dentro de un folder.
- **Seleccionar, mover y borrar en la lista** (fase D): el botón `Select` (pasa a `Done`) convierte
  tocar una fila en cogerla; la casilla cuelga en el margen de la tarjeta, fuera de la retícula, y
  las filas cogidas llevan las rayas de la app. La flecha de cada folder sigue abriéndolo. Lo cogido
  espera en una bandeja que flota abajo a la derecha, sobre la lista (`VaultTray.vue`, con una hoja
  asomando por cada elemento de más, hasta dos). La fila elegida despliega su cuadro de rayas de
  izquierda a derecha y, cuando termina, entra la bandeja con un muelle suave: la tarjeta sube y crece
  desde su esquina mientras se abre su contorno, y luego las hojas salen de debajo; cada elemento
  nuevo le da un pequeño salto, y al irse se hunde hacia la esquina. Se mantiene mientras se navega y
  no se pierde al pulsar `Done`. Desde la bandeja
  se mueve todo a la vez con `Move to…` (árbol de folders, `VaultFolderTree.vue`, reutilizable para
  elegir folder al guardar) o con `Move here` al folder abierto, y se borra con una pregunta que
  cuenta lo que hay dentro. Los destinos imposibles salen en gris con el motivo (`moveRefusal` en
  `lib/vaultTree.ts`, las mismas reglas que la API). Mientras se selecciona, arrastrar está apagado.
- **Vault vacío** (`VaultStart.vue`, 15-dic-2026): sin ninguna categoría, la barra de filtros se oculta y,
  en cualquier vista, una sola hoja partida en dos ocupa la página: `Import bookmarks`, el camino
  principal, y `New category`, que abre la tarjeta de siempre en el tapiz. Con categorías pero sin enlaces, la introducción lleva «No links yet» con
  el enlace a importar.
- **Desk** (`VaultDesk.vue`, 4-dic-2026): tercera vista del interruptor (`Tiles | List | Desk`), pensada
  para ordenar muchos enlaces de golpe, como tras importar. Comparte con la lista el folder de la URL
  (`?in=`), las migas (`VaultListCrumbs.vue`) y `Order`; pasar de una a otra no pierde el sitio. A la
  izquierda (columnas 1–7), la rama abierta: primero los enlaces propios de cada folder (favicon, título
  y debajo la dirección) y luego sus subfolders, plegados al empezar y desplegables con la flecha
  grande de importar (`.vault-fold-toggle`). Las filas llevan las rayas al pasar el ratón y las
  conservan al cogerlas. No hay botón `Select`: tocar una fila la coge y Shift+clic coge un rango; al
  pasar el ratón salen la flecha para abrir el enlace y la papelera. A la derecha, fijo y con la sombra
  rayada de las hojas, el árbol de destinos (`VaultFolderTree.vue`, también plegado al empezar y con las
  mismas flechas grandes, que comparte con la bandeja y Save web) con un
  buscador que lista los folders por su ruta y una fila «Vault · as categories»; un clic mueve lo cogido
  (`POST /vault/move`) y lo movido queda marcado en su sitio nuevo, con el camino desplegado. `Undo`
  devuelve cada grupo a su folder de antes (una llamada por origen). Se arrastra (`lib/usePointerDrag.ts`):
  una fila de la izquierda va con el resto de lo cogido si estaba cogida, y un folder de la derecha va
  solo, a otro folder o a «Vault · as categories»; mientras, el puntero es la mano de agarrar, lleva
  una ficha del primer elemento (favicon, título y dirección, o el icono de Tiles y el nombre del folder), con la sombra
  rayada y el número cuando son varios, y debajo dónde caerá; y
  quedarse un momento sobre un folder plegado lo despliega. El arrastre va con eventos de puntero y no
  con el drag and drop del navegador, que en Firefox no arranca desde un botón; los folders llevan
  `data-drop-folder-id`. Borrar sale de la papelera de cada fila, del `Delete` de cada folder de la
  derecha o de los cogidos, y siempre pregunta antes, con la cuenta (`deleteQuestion` en
  `lib/vaultTree.ts`) y los nombres, en la ventana de confirmar de toda la app (ver «Confirmar»). Hecho el borrado, un aviso abajo a la derecha
  (`AppToast.vue`) dice qué se ha borrado y se va solo a los cinco segundos. Un arrastre se cancela con
  el botón derecho o con Escape: no se mueve nada y no se abre el menú del navegador. La vista se
  guarda en la cuenta como las otras (`view: 'desk'`, sin migración: la columna es texto).
- **Confirmar** (`lib/confirm.ts`, `ConfirmDialog.vue`, 4-dic-2026): todo borrado de la app (una web, una
  colección, un folder, un link, lo cogido en la bandeja o en Desk) pregunta antes en una ventana modal
  en el color de contraste, invertida respecto a la página, en lugar del `confirm()` gris del
  navegador. `askToConfirm()` devuelve una promesa con la respuesta, y `App.vue` tiene montada la
  única ventana (un `<dialog>` nativo: Escape o `Keep` dicen que no, y el foco empieza en `Keep`).
- **Collections** (`CollectionsView.vue`, `CollectionColumn.vue`): una columna por colección, tan
  alta como deja la ventana y en fila con scroll horizontal. El nombre recorre el marco en
  minúscula, con el título en mayúsculas arriba a la izquierda, y dentro van en círculos las
  capturas de sus primeras webs sobre las rayas de la cabecera. Al pasar el ratón, la columna se
  ensancha con un rebote elástico a costa de sus vecinas (la fila no cambia de ancho) y los
  círculos flotan despacio, cada uno a su ritmo (nada se mueve con movimiento reducido). `/collections/:id`
  (`CollectionView.vue`) muestra sus webs y permite renombrarla o borrarla. Para que la fila ocupe
  el alto, la app es una columna de la altura de la ventana (`.app-layout`).
- **Mosaico**: al arrastrar una tarjeta, una copia local cambia de orden al momento y la API guarda
  la posición después. Si la API falla, se vuelve al orden de la caché.
- **Tarjeta del mosaico** (`WebCard.vue`): el título, a la izquierda, abre la ventana de
  información igual que la imagen; a la derecha, los iconos Edit y Open.
- **Ventanas de información** (`lib/infoWindows.ts`, `FloatingWindow.vue`, `WebInfoWindow.vue`):
  ventanas flotantes de solo lectura, varias a la vez, que se pueden mover, cambiar de tamaño por
  los lados, el borde de abajo y las esquinas inferiores, minimizar y maximizar. La activa (la que
  está delante) lleva un punto que parpadea. La imagen va a la izquierda y la información en una
  columna a la derecha que se puede ensanchar; al abrirse, una imagen muy alta no pasa de 4:3 y hace
  scroll. A pantalla completa, o si la ventana es estrecha, la información pasa debajo: su franja
  con el título se queda visible abajo mientras la imagen sube, y después sube el texto sobre la
  imagen. `WebInfoWindow` mide la imagen y el bloque de información y se los pasa al CSS
  (`--image-height`, `--details-height`), que lo resuelve con `position: sticky`.
- **Tema** (`lib/theme.ts`): pone `data-theme` en `<html>`. Sigue el tema del sistema hasta que se
  elige uno con el botón de la cabecera, que se recuerda en `localStorage`.
- **Arranque** (`lib/supabase.ts`): la app se monta enseguida y el router espera a `authReady`, que
  se resuelve al saber si hay sesión. Si Supabase no responde en 10 segundos o da un error de
  conexión, se muestra la página de error en lugar de dejar la pantalla en blanco; cualquier otro
  error (p. ej. un token revocado) lleva al login.
- **Página de error** (`lib/appError.ts`, `ErrorPage.vue`): sustituye a toda la app cuando no se
  puede usar, con un botón para recargar. Tres tipos: `sign-in` (Supabase no responde al
  arrancar), `server` (la API no responde: `fetch` falla o el proxy devuelve 502, 503 o 504) y
  `unexpected` (un error en un componente, capturado por `app.config.errorHandler`). Se queda el
  primer error, porque los siguientes suelen ser consecuencia suya.
- **Fichas a pantalla completa** (`ScreenCard.vue`): el login y la página de error comparten la
  misma ficha de línea fina con sombra sobre el mosaico tenue. El login distingue entre
  contraseña incorrecta y no poder contactar con Supabase.
- **Pantalla de carga**: la misma maqueta al 30 % de opacidad, palpitando (sin animación si el
  sistema pide reducir el movimiento). Lo ya conocido sale como texto; lo que depende de los datos,
  como cajas vacías, y las imágenes, como su recuadro cruzado en aspa. `AppSkeleton` cubre el
  arranque y `SkeletonCards` las tarjetas del mosaico mientras llegan las webs.

## Seguridad

- **SSRF**: la API abre las URLs que se guardan. `lib/safe-fetch.ts` bloquea IPs no públicas (localhost, redes
  privadas, 169.254.x…) comprobándolas **al conectar** y en cada redirección, con tiempo y tamaño máximos.
- **RLS activado en todas las tablas** (migración `0002`). Con la clave pública del front, la API REST de Supabase
  podría leer tablas de `public`; con RLS y sin políticas queda cerrado. La API se conecta como propietaria y no le afecta.
- **Aislamiento**: cada consulta filtra por `user_id`; no se pueden asignar colecciones de otra usuaria.
- Las imágenes son públicas pero con rutas imposibles de adivinar (uuids).
- Las imágenes subidas se validan por su contenido real con sharp, no por la extensión.

## Fases

| Fase | Contenido | Estado |
|---|---|---|
| 1 · Base | Login, CRUD de webs, tags y colecciones, búsqueda, vista previa por `og:image` o imagen manual | Validada con el Supabase real (1-oct-2026) |
| 1b · Tests de la API | Vitest en el monorepo. Tests de la API y de `shared` | Hecha: tests y código de la fase 1 revisado (inglés, nombres, comentarios) |
| Mejoras del mosaico | Ventanas de información, usuaria en la cabecera, ordenación y orden propio arrastrando (PR #1) | Hecha (3-oct-2026) |
| Tema | Cambio entre tema claro y oscuro, colores en variables CSS (PR #2) | Hecha (12-oct-2026) |
| Arranque y errores | Arranque sin pantalla en blanco, pantalla de carga y página de error única (PR #3) | Hecha (14-oct-2026) |
| Login | Login con el mismo estilo que la página de error y errores claros (PR #4) | Hecha (14-oct-2026) |
| Despliegue gratuito | Publicar la app sin coste para usarla la usuaria y su compañera (ver «Despliegue») | Hecha (15-oct-2026): https://begiz.onrender.com |
| Diseño | Diseño visual de la plataforma. Hecho: cabecera de celdas con la pestaña activa invertida y mosaico a pantalla completa (hasta cinco tarjetas por fila según el ancho, barra de filtros en celdas, acciones View, Edit y Open), todo en Geist Mono (PR #9, 26-oct-2026). Falta: revisar el resto de páginas | Paleta hecha (PR #23, 20-nov-2026). Cabecera rediseñada como barra flotante (16-dic-2026). **Siguiente**: recoger un sistema de diseño y pasar al estilo actual las páginas que siguen con el provisional |
| Collections | Una columna por colección con su portada y una página por colección, que sustituye al filtro oculto del mosaico | Hecha; renombrar y borrar validados con el Supabase real (17-nov-2026) |
| Vault | Segundo espacio para guardar marcadores en folders anidados, con selección múltiple y buscador (ver «Vault») | Hecha: API, tests y front (17-nov-2026, PR #21), rejilla dispersa de categorías con iconos de Phosphor (fill); anidado, selección múltiple, importar y exportar con el plan «Vault anidado» |
| Vault anidado | Plan del 20-nov-2026 (parte 06 del PDF, ver «Vault anidado»). A · anidado en la API · B · vista de lista · C · tercer nivel en el tapiz · D · herramientas (seleccionar, mover, borrar) · E · importar · F · exportar | Hecha: A, B y C (PR #26, 25-nov-2026); D (PR #27 y #28, 25-nov-2026); E (PR #29, 10-dic-2026); F (PR #30, 10-dic-2026). Cierre y cambios respecto al plan en la parte 07 del PDF |
| 2 · Captura | Pantallazo automático al guardar en Mosaic. Planteamiento aprobado el 2-nov-2026: un servicio externo de capturas en lugar de un contenedor con Chromium (parte 05 del PDF). Las webs actuales no cambian | Sin fecha |
| 3 · Extensión | Extensión de navegador (WXT + Vue) usando la misma API | Planificada |
| 4 · Componentes | RF-F1: guardar componentes concretos (tabla `components` que apunta a `webs`) | Futuro |
| Idiomas | Selector de idioma en la interfaz: inglés (por defecto) y español | Futuro |
| Vista pública | Que otras personas puedan ver tu mosaico y tus colecciones con un enlace, sin cuenta | Futuro |

### Vault

Plan aprobado el 2-nov-2026; requisitos RF-13 a RF-21 en la parte 05 del PDF. Las pantallas pueden
cambiar al diseñarlas.

- **Dos espacios**: Mosaic es lo que ya existe y no cambia. Vault guarda marcadores sin imagen.
  «Save web» guarda en el espacio en el que estés, sin preguntar.
- **Tablas propias** (`vault_folders`, `vault_links` y tags propios), porque casi no comparten nada
  con `webs` y así el mosaico no corre riesgo. Cada folder apunta a su folder madre, sin límite de
  niveles, y cada enlace está en un solo folder o categoría, nunca suelto en la raíz. Necesitan RLS, como todas.
- **Borrar un folder** borra lo que contiene, tras un aviso con el recuento.
- **Importar y exportar**: formato HTML de marcadores de Netscape. Importar conserva el árbol y los
  tags, omite los enlaces repetidos y termina con un resumen. Exportar añade una carpeta `Mosaic`
  con los enlaces y tags del mosaico; si se vuelve a importar, entra como un folder más.
  Decidido el 4-dic-2026 (`docs/begiz-marcadores.pdf`, plan D): exportar es una copia de seguridad
  para cargar en cualquier navegador, y todo sale como marcadores normales, sin marcar ninguna
  categoría como barra ni como móvil; cada uno los coloca luego en su navegador. Importar no cambia.
  Probado el 10-dic-2026 en perfiles nuevos de Firefox («Menú de marcadores») y Edge («Otros
  marcadores»): se conservan carpetas, orden y la carpeta `Mosaic` al final; los tags, solo en Firefox.

### Vault anidado (plan del 20-nov-2026)

Parte 06 del PDF. El 17-nov el Vault quedó en dos niveles exactos; al preparar la importación se vio
que los marcadores del navegador anidan a cualquier profundidad, y aplanarlos con la ruta en el
nombre (`Design / Fonts`) se descartó.

- **Reglas**: las categorías siguen siendo el primer nivel (desde el 4-dic-2026 también con enlaces
  propios, que el tapiz lista bajo sus folders). Los folders, de
  cualquier nivel, pueden tener enlaces y subfolders a la vez. Mover un folder dentro de sí mismo o
  de un descendiente se rechaza (bucle). Recuentos totales, incluidos los subfolders. El buscador
  muestra la ruta de cada resultado. Todo se ordena por nombre. No cambia el esquema: `parent_id` ya
  lo permite; cambian las reglas de la API y sus tests. Los recuentos totales y la ruta los calcula el
  front con el árbol que ya monta (la API sigue dando el `linkCount` propio de cada folder).
- **Vista de lista** (RF-23, hecha): alternativa más pequeña al tapiz, un nivel cada vez, elegida
  junto a `Order` y guardada en la cuenta. El tapiz sigue siendo la vista por defecto.
- **Tercer nivel en el tapiz** (RF-24, hecho con la propuesta «C · Pila» del lienzo,
  `VaultFolderStack.vue`): dentro de un folder abierto, sus subcarpetas son tarjetas y debajo van los
  enlaces de la carpeta en la que se está. Abrir una tarjeta que tiene carpetas añade su nivel debajo,
  con las tarjetas entrando una tras otra; los niveles de arriba se encogen con una transición (a
  tarjetas medianas y después a tiras con solo el nombre), así que el más hondo siempre tiene el sitio.
  Pulsar una tarjeta de arriba vuelve a ese nivel; pulsar la abierta la cierra. Sin animación si el
  sistema pide reducir el movimiento. Ordena tarjetas y enlaces como la lista. Cada nodo del tapiz
  lleva su subárbol completo (`nested`), así que los recuentos de los cuadros y la búsqueda cuentan
  todos los niveles.
- **Herramientas** (RF-25, hechas en la lista; Desk las amplía para ordenar lo importado):
  seleccionar enlaces y folders, uno o varios; moverlos arrastrando o eligiendo destino; borrar
  varios; crear subfolders. Retoma la propuesta de «Move to» sin que la barra desplace la lista.
  RF-26: el selector de folder de `Save web` muestra el árbol (hecho el 25-nov-2026, con creación
  de folders y categorías en él).
- **Importar** (revisado el 24-nov-2026, sustituye a la categoría única «Imported <fecha>»): en dos
  tiempos. Antes de importar, la usuaria marca qué carpetas del archivo son categorías (vienen
  marcadas las de debajo de la raíz del navegador, sin «Bookmarks bar»); después, la app la lleva a
  la vista de lista con lo importado señalado, para organizar el resto con las herramientas de
  siempre. La pantalla de importación solo elige categorías: no hay un segundo organizador. La API
  tiene dos llamadas: vista previa (lee el archivo y devuelve el árbol y los repetidos, sin guardar
  nada) e importar (recibe otra vez el archivo con las elecciones y lo guarda en una transacción;
  máximo ~5 MB).
  Decidido el 1-dic-2026 y revisado el 3-dic-2026: solo entra lo marcado (lo no marcado y los enlaces
  sueltos del archivo se descartan; ya no hay categoría «Imported <fecha>»). Además de carpetas
  enteras se pueden marcar solo los enlaces propios de una carpeta («Links in Bookmarks bar»), para que
  sus subcarpetas sigan siendo categorías aparte, y los enlaces fuera de toda carpeta (categoría
  «Loose links»); cada marca es una categoría con esos enlaces dentro. Solo se marca una
  carpeta por rama (marcar `Design` trae todo su árbol y desactiva las marcas dentro). Cada carpeta marcada elige destino:
  categoría nueva o unirse a una existente; viene propuesta la existente cuyo nombre coincide sin
  contar mayúsculas, tildes, espacios ni signos (`Design.`, `design`, `DESIGN*_*`), y lo que la regla
  no adivina (`Diseño` y `Design`) se elige a mano. Dentro, las carpetas con el mismo nombre (con la
  misma regla) se juntan. Los enlaces propios de una carpeta marcada van directamente a su categoría. Repetidos:
  la dirección ya está en el Vault o sale antes en lo marcado; las direcciones que no son webs
  (`javascript:`, `place:`) se cuentan aparte. No se crean carpetas que no traen ningún enlace nuevo,
  así que reimportar el mismo archivo no cambia nada. Se conserva el orden del archivo, los tags de
  Firefox (`TAGS`) y el favicon si el archivo trae su dirección (`ICON_URI`); no se visitan las páginas
  ni se guarda la fecha de cada marcador. Firefox y Zen meten cada favicon como imagen (`ICON="data:…"`):
  el front los quita antes de enviar el archivo, y el límite de 5 MB cuenta lo que queda.
  API: `POST /api/vault/import/preview` y `POST /api/vault/import` (`lib/bookmarks-file.ts` lee el
  archivo por el orden de `<DL>`, `<H3>` y `<A>`, porque un analizador HTML anida mal este formato).
- **Exportar** (fase F, 9-dic-2026; plan D de `docs/begiz-marcadores.pdf`): `Export`, al lado de
  `Import`, descarga `begiz-bookmarks-AAAA-MM-DD.html` con la fecha de la usuaria, sin pantalla
  intermedia. Cada categoría sale como una carpeta normal, sin marca de barra, con sus enlaces primero y
  luego sus folders, en el orden propio de la lista; cada enlace lleva su fecha (`ADD_DATE`,
  `LAST_MODIFIED`), su favicon (`ICON_URI`) y sus tags (`TAGS`, que solo lee Firefox). Al final va la
  carpeta `Mosaic`, con las webs en el orden del mosaico y sus tags, sin imágenes ni colecciones; no
  sale si el mosaico está vacío. Lo exportado vuelve a entrar igual por la importación (hay un test que
  lo comprueba). API: `GET /api/vault/export` (`lib/vault-export.ts`); como pide la sesión, el front
  lo pide y se lo pasa al navegador como archivo (`lib/downloadBookmarks.ts`).
- **Sangría** (fase C): pequeña y con tope de 3–4 niveles en el tapiz; más abajo, la ruta
  (`… › Serif`) o entrar en la carpeta, que pasa a ocupar el tapiz con migas para volver. Sin límite
  de niveles en los datos (decidido el 24-nov-2026).
- **Para más adelante**: herramientas también en el tapiz; revisar la sangría en niveles profundos.

### Arranque y sesión

- **Sesión rechazada**: si la API responde 401 (sesión caducada o revocada), el front borra la
  sesión guardada y vuelve al login. Cerrar sesión, hacerlo en otra pestaña o un 401 acaban en el
  mismo sitio (un `watch` sobre la sesión en `App.vue`).
- **Si el JavaScript no carga**: `index.html` lleva un mensaje dentro de `#app` que Vue sustituye al
  arrancar; si la app no llega a montarse, aparece a los 8 segundos.

### Vista pública (futuro)

Idea aprobada para más adelante: que cualquiera con un enlace pueda ver el mosaico de la usuaria
y sus colecciones, en solo lectura y sin iniciar sesión. El alcance exacto está por decidir.

- **Qué se vería**: el mosaico y las colecciones con sus páginas. Por decidir si se muestran los
  enlaces a las webs originales, las notas y los tags.
- **Qué se comparte**: por decidir si es todo el mosaico o solo las colecciones que se marquen
  como públicas.
- **Requisito previo**: la app tiene que estar desplegada (ver «Despliegue»).
- **Cómo encajaría**: rutas públicas de solo lectura en la API, sin sesión, que solo devuelven lo
  marcado como público. El front nunca leería la base de datos directamente, igual que ahora.

### Idiomas (futuro)

- **Front**: `vue-i18n`, con un archivo de textos por idioma (`en`, `es`). El idioma elegido se
  recuerda en el navegador.
- **API**: los errores devolverían también un código (p. ej. `collection_name_taken`) además del
  mensaje, para que el front muestre el texto en el idioma elegido. Los mensajes de validación de
  Zod se traducirían igual en el front.
- El código sigue siempre en inglés; solo cambian los textos de pantalla.
- Mejor hacerlo **después de la fase de diseño**, cuando los textos de la interfaz sean estables.

### Tema claro / oscuro

- Los colores están en variables CSS al principio de `apps/web/src/style.css`
  (`--color-background`, `--color-text`, `--color-border`, `--color-muted`, `--color-error`), con
  un juego para cada tema. Cambiar de tema solo cambia qué juego se usa. `--font-mono` es Geist
  Mono (paquete `@fontsource-variable/geist-mono`), la tipografía de toda la app.
- Por defecto se sigue la preferencia del sistema; si la usuaria elige uno a mano, se recuerda en el
  navegador.
- En la **fase de diseño**, la paleta se define en las dos variantes sobre esas mismas variables.

### Tests

- **Herramienta**: Vitest en todos los paquetes, con un `pnpm test` en la raíz.
- **Fase 1b**: convertir en tests automáticos las 34 comprobaciones manuales de la fase 1 (tags,
  filtros, colecciones, imágenes, validaciones, SSRF, borrado y aislamiento entre usuarias).
  - Las rutas se prueban con `app.request()` de Hono, sin levantar el servidor.
  - La base de datos es **PGlite** (Postgres en memoria, sin Docker), con las mismas migraciones
    de Drizzle. Los tests nunca tocan el Supabase real.
  - Los tests firman tokens como los de Supabase, así que pasan por la validación real del JWT.
  - Las descargas de páginas externas se simulan (`test/fake-web.ts`). La protección SSRF se prueba
    aparte con el código real.
- **Front**: tests de componentes (`@vue/test-utils`) solo para la lógica que no cambie con el
  diseño (filtros en la URL, pegado de imágenes). Se añaden al cerrar la fase de diseño.
- **A partir de la fase 1b**, cada fase se cierra con sus tests y `pnpm test` en verde.

## Despliegue

El despliegue se hace en dos etapas. El código es el mismo en las dos: solo cambian los proveedores
y las variables de entorno.

### Etapa 1 · Gratuita (en marcha desde el 15-oct-2026)

Para usarla la usuaria y su compañera y ver qué tal funciona. Coste: 0 €.

| Pieza | Dónde | Por qué |
|---|---|---|
| Front | Render, «Static Site» gratuita | Gratis para webs estáticas; sirve `apps/web/dist`. Front y API quedan en el mismo proveedor. |
| API | Render, plan gratuito (servicio web Node) | Ejecuta Node tal cual, con `sharp`, y no pide tarjeta. |
| Login y base de datos | Un **segundo proyecto de Supabase**, solo para producción | El plan gratuito permite dos proyectos. Así los datos reales no se mezclan con los de desarrollo y las migraciones se prueban antes en desarrollo. |
| Imágenes | Supabase Storage del proyecto de producción, bucket público | Compatible con S3, así que la API usa el modo `STORAGE_DRIVER=s3` que ya existe. No hace falta otra cuenta ni tarjeta. |

Se descartó Cloudflare Workers para la API, aunque es gratis y Hono funciona ahí: `sharp` y la
descarga segura de páginas (`safe-fetch`) dependen de Node, y habría que reescribir esa parte.

**Por qué el front no va a Cloudflare Pages** (cambiado el 15-oct-2026). En España, LaLiga hace
bloquear IPs de Cloudflare en días de partido, y con ellas caen webs que no tienen nada que ver.
Render usa IPs propias, compartidas solo entre sus clientes (su tráfico también cruza la red de
Cloudflare, pero el bloqueo es por IP): reduce el riesgo, no lo elimina, igual que con cualquier
proveedor. Supabase (login e imágenes) usa IPs de Cloudflare, así que durante un bloqueo podrían
fallar el inicio de sesión o las imágenes; se acepta en esta etapa, porque cambiar de proveedor de
login no compensa. La API no se ve afectada al hablar con Supabase: lo hace desde Render, fuera de
España.

**Peajes del plan gratuito**

- **Render duerme la API** tras unos 15 minutos sin peticiones. La primera petición después tarda
  unos 30–60 s en despertarla; mientras, se ve la pantalla de carga.
- **Supabase pausa el proyecto** tras unos 7 días sin uso. Con uso habitual no pasa.
- **Límites aproximados** (se comprueban al desplegar, porque cambian): Supabase da 500 MB de base
  de datos, 1 GB de archivos y 5 GB de descarga al mes; Render, 512 MB de memoria.
- **Sin copias de seguridad automáticas** de la base de datos.
- **Chromium no cabe**: necesita más memoria de la que da Render gratis. Por eso la fase 2 (captura)
  se plantea con un servicio externo.

**Pasos**

1. ~~Preparar el código~~ (hecho): sesión rechazada → login, error de carga en colecciones,
   mensaje de respaldo en `index.html`, `forcePathStyle` en el cliente S3 (con test) y versiones
   de Node y pnpm fijadas en `package.json`.
2. ~~Proyecto de Supabase de producción~~ (hecho): `chxhhjyxzrwtstqvrmdt`, en `eu-north-1`
   (Estocolmo), con el registro público desactivado. Migraciones aplicadas con
   `read -rs DATABASE_URL && export DATABASE_URL; pnpm db:migrate`: la variable de la terminal
   tiene prioridad sobre `apps/api/.env`, y la contraseña no queda en ningún archivo.
3. ~~Bucket público `images` en Supabase Storage y sus claves S3~~ (hecho; valores de ejemplo en
   `apps/api/.env.example`).
4. ~~API en Render~~ (hecho: https://begiz-api.onrender.com, comprobación de salud en `/health`).
   Instala con `pnpm install --frozen-lockfile` y arranca con `pnpm --filter @webs/api start`, en
   la región de Frankfurt, la más cercana al proyecto de Supabase de producción (`eu-north-1`,
   Estocolmo). La `DATABASE_URL` es la del «Session pooler» de Supabase, igual que en desarrollo,
   porque la conexión directa solo es IPv6.
5. ~~Front como «Static Site» en Render~~ (hecho: https://begiz.onrender.com). Construye con
   `pnpm install --frozen-lockfile && pnpm --filter @webs/web build` y publica `apps/web/dist`,
   con `VITE_API_URL` apuntando a la API y `CORS_ORIGIN` en la API apuntando al front. Una regla
   de reescritura `/*` → `/index.html` hace que la SPA cargue en todas las rutas.
6. ~~Prueba de punta a punta con las dos cuentas~~ (hecho, 15-oct-2026).

**Migraciones en producción**

Render despliega el código solo al entrar algo en `main`, pero **no toca la base de datos**. Si
una PR trae migraciones nuevas (`apps/api/drizzle/`), hay que aplicarlas a mano en producción
después de fusionarla, con el mismo comando del paso 2. Si no, la API nueva lee tablas o columnas
que no existen y responde «Internal server error».

Así pasó el 15-dic-2026: las migraciones 0004 a 0009 (todo el Vault) nunca se aplicaron en
producción, y el Vault y la importación daban error. El log de begiz-api decía
`relation "vault_folders" does not exist`; aplicarlas lo arregló.

`pnpm db:migrate` usa `apps/api/src/db/migrate.ts` en vez de `drizzle-kit migrate`, que ese día
falló sin decir por qué. El script aplica lo mismo y, si algo falla, muestra el error de Postgres.

### Etapa 2 · Profesional (futuro)

Cuando haya que abrirla a más gente. Se da el salto con cualquiera de estas señales:

- entra gente de fuera, o se activa la vista pública;
- el arranque lento de Render molesta;
- los datos ya importan lo suficiente como para necesitar copias de seguridad.

| Pieza | Dónde | Coste aproximado |
|---|---|---|
| Front | Render, «Static Site», con dominio propio | Gratis |
| API | Render de pago (no se duerme) o Railway | ~7 $/mes |
| Captura (fase 2) | Servicio externo de capturas, según el volumen; un worker propio con Chromium y ~1–2 GB de memoria costaría ~7–25 $/mes | Desde ~7 $/mes si se supera el cupo gratuito |
| Login y base de datos | Supabase Pro: sin pausas, copias de seguridad diarias y más espacio | 25 $/mes |
| Imágenes | Cloudflare R2: 10 GB gratis y sin coste por descarga, que es lo que más crece con más gente. Pendiente de revisar por los bloqueos de LaLiga a Cloudflare | Gratis al principio |
| Dominio | Uno propio, p. ej. `begiz.app` (`api.` para la API, `files.` para las imágenes) | ~10–15 €/año |

En total, unos 32 $/mes sin la captura. Se puede subir por partes: lo primero suele ser la API de
pago (~7 $/mes) para quitar el arranque lento, manteniendo Supabase gratuito.

**Qué cambia al pasar**

- **Imágenes a R2**: copiar los archivos del bucket (por ejemplo con `rclone`) y cambiar las
  variables `S3_*` y `FILES_PUBLIC_URL`. La base de datos guarda la clave de cada imagen, no su URL,
  así que no hay que tocarla.
- **Supabase Pro**: se sube de plan el mismo proyecto, sin migrar nada.
- **Registro de cuentas** (decidido el 14-oct-2026: se deja para esta etapa). Hasta entonces las
  cuentas se crean a mano en el panel de Supabase. Cuando se abra:
  - activar el registro público en Supabase y añadir una pantalla «Create account» enlazada desde
    el login (con propuesta previa en el lienzo de diseño, porque sigue el estilo brutalista);
  - confirmación por email y «Forgot password?», con un servicio de correo propio (p. ej. Resend,
    con plan gratuito): el correo de Supabase gratuito tiene un límite muy bajo de envíos;
  - la API no cambia: cada cuenta ya ve solo sus datos;
  - por decidir: registro abierto a cualquiera o solo por invitación.
- **Vigilancia**: aviso si la API cae (un comprobador de disponibilidad gratuito) y registro de
  errores del front y la API (p. ej. Sentry, que tiene plan gratuito).
