# GameOver Bingo v2

Aplicación web de bingo con tablas 5×5. Los clientes ven las tablas disponibles, seleccionan varias, ven el total y las reservan sin pisar tablas ocupadas. Un administrador protegido con PIN cambia el precio por tabla y el estado de las tablas de forma persistente.

- Backend: Node.js + Express (capas: rutas → controladores → servicios → repositorios).
- Frontend: HTML, CSS y JavaScript sin dependencias, servido por el mismo Express desde `public/`.
- Persistencia: PostgreSQL si existe `DATABASE_URL` (obligatorio en producción y en Render). Archivo JSON con escritura atómica solo en desarrollo local.
- Diseño responsive real: pensado para pantallas táctiles de celular y para escritorio.

## Inicio rápido (local)

Requisitos: Node.js 20 o superior y npm.

```bash
npm install
cp .env.example .env
# Edita .env y define ADMIN_PIN (obligatorio, mínimo 4 caracteres)
npm start
```

Abre <http://localhost:3000>.

Para desarrollo con reinicio automático:

```bash
npm run dev
```

Si `ADMIN_PIN` no está definido, el servidor no arranca y muestra un error claro.

## Variables de entorno

| Variable | Obligatoria | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | `development` en local. En Render vale `production` automáticamente. |
| `PORT` | No | `3000` | Puerto HTTP. Render lo define automáticamente. |
| `ADMIN_PIN` | Sí | — | PIN de administración (mínimo 4 caracteres). Solo se lee en el servidor. Usa uno propio en producción. |
| `DATABASE_URL` | En producción / Render | — | URL de PostgreSQL (`postgres://` o `postgresql://`). Si existe, se usa en lugar del archivo JSON. |
| `DATABASE_SSL` | No | automático | `true` = SSL, `false` = sin SSL, vacío = automático (SSL si el host no es local o si la URL trae `sslmode`). |
| `DATA_FILE` | No | `data/bingo.json` | Ruta del archivo JSON. Solo se usa en desarrollo local sin `DATABASE_URL`. |
| `DEFAULT_PRICE` | No | `5` | Precio inicial por tabla. Solo se usa al crear el almacén por primera vez. |
| `CURRENCY` | No | `USD` | Código ISO de 3 letras para mostrar importes. |
| `CORS_ORIGIN` | No | — | Orígenes permitidos separados por coma. Vacío = solo mismo origen (no se envía CORS). |

## Persistencia (precio, estados y reservas)

Nada de esto vive solo en memoria RAM:

- **Precio por tabla, ronda y estado de cada tabla** se guardan en el repositorio.
- **PostgreSQL (`DATABASE_URL`)**: `src/repositories/postgres/`. Al arrancar se crean las tablas `bingo_settings` y `bingo_boards` si no existen y se siembran las 60 tablas. Las reservas usan una transacción real (`BEGIN` / `COMMIT` / `ROLLBACK`) y bloquean las filas con `SELECT ... FOR UPDATE` en orden fijo (`ORDER BY id`), lo que evita condiciones de carrera e interbloqueos incluso con varios procesos. **Es el modo pensado para Render.**
- **Archivo JSON (solo desarrollo local)**: `src/repositories/json/`. Cada escritura va a un archivo temporal, se sincroniza a disco y se renombra sobre el archivo final (atómico). Las lecturas van al disco en cada petición.
- **Regla de producción**: si `NODE_ENV=production` (Render lo define solo) o existe `RENDER=true` y falta `DATABASE_URL`, el servidor **no arranca** y explica el motivo. Así nunca se guardan datos en el disco efímero de Render.
- **Repositorio desacoplado**: `src/repositories/index.js` elige el motor. Controladores y servicios solo hablan con la interfaz (`settings`, `boards`, `withTransaction`).
- **El servidor manda**: el precio se lee de la persistencia en cada petición y el total se calcula en el servidor en cada `POST /api/boards/select`. El total del navegador es solo una vista previa.

## API

Base: `/api`. Todos los errores son JSON con la forma `{ "error": { "code", "message", ...detalles } }`.

| Método | Ruta | Autenticación | Descripción |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Pública | Estado del servidor. Responde `200` con `status: "ok"` y el motor de persistencia (`storage`). |
| `GET` | `/api/boards` | Pública | Tablas 5×5 con estado, precio actual, ronda y contadores. |
| `POST` | `/api/boards/select` | Pública | Reserva las tablas indicadas (todas o ninguna). |
| `GET` | `/api/admin/verify` | PIN | Verifica el PIN y devuelve precio y ronda actuales. |
| `PUT` | `/api/admin/price` | PIN | Actualiza y persiste el precio por tabla. |
| `POST` | `/api/admin/boards/status` | PIN | Cambia estados o reinicia la ronda. |

Las rutas de administración requieren la cabecera `X-Admin-PIN: <PIN>`. Si falta o no coincide, responden `401` con `ADMIN_AUTH_REQUIRED` o `ADMIN_AUTH_INVALID`. El PIN se valida con comparación de tiempo constante (SHA-256 + `timingSafeEqual`), nunca se registra y nunca se guarda en `public/`.

### `GET /api/health`

```json
{
  "status": "ok",
  "service": "gameover-bingo-v2",
  "storage": "postgres",
  "timestamp": "2026-01-01T12:00:00.000Z",
  "uptimeSeconds": 42
}
```

### `GET /api/boards`

```json
{
  "boards": [
    {
      "id": "001",
      "numbers": [[3, 18, 33, 47, 62], [7, 22, 41, 55, 70], [11, 27, null, 50, 64], [14, 19, 38, 52, 66], [5, 25, 44, 59, 75]],
      "status": "available",
      "updatedAt": "2026-01-01T12:00:00.000Z"
    }
  ],
  "pricePerBoard": 5,
  "currency": "USD",
  "round": 1,
  "counts": { "available": 60, "reserved": 0, "sold": 0, "total": 60 },
  "updatedAt": "2026-01-01T12:00:00.000Z"
}
```

Cada tabla tiene 5 filas × 5 columnas. Las columnas son B (1–15), I (16–30), N (31–45), G (46–60) y O (61–75). El centro (`fila 3, columna 3`) es libre y se representa como `null`. Hay 60 tablas (`001`–`060`), generadas de forma determinista y validadas con `validateBoard`.

### `POST /api/boards/select`

Cuerpo: `{ "boardIds": ["001", "002"] }`. Se aceptan strings `"001"` o enteros (`1` se convierte en `"001"`); los duplicados se eliminan.

- `200`: reserva confirmada. Todas las tablas pasan a `reserved` y se devuelve el total calculado en el servidor.
- `400`: cuerpo inválido, formato de ID incorrecto (`INVALID_BOARD_IDS`) o tablas inexistentes (`UNKNOWN_BOARDS` con `unknownIds`).
- `409`: alguna tabla está `reserved` o `sold`. **No se reserva ninguna** y se devuelve `occupiedIds` y `conflicts`.

```json
{
  "selectedIds": ["001", "002"],
  "quantity": 2,
  "unitPrice": 5,
  "total": 10,
  "currency": "USD",
  "round": 1,
  "status": "reserved"
}
```

Conflicto (`409`):

```json
{
  "error": {
    "code": "BOARD_CONFLICT",
    "message": "Una o más tablas ya no están disponibles. No se reservó ninguna.",
    "occupiedIds": ["002"],
    "conflicts": [{ "id": "002", "status": "reserved" }]
  }
}
```

### Administración

`PUT /api/admin/price` con `{ "pricePerBoard": 7.5 }` → `{ "pricePerBoard": 7.5, "currency": "USD", "round": 1, "updatedAt": "..." }`. El precio debe ser mayor que 0 y no mayor que 100000. Si llega con más de 2 decimales, se redondea a 2.

`POST /api/admin/boards/status` admite dos formas:

- Cambiar estado: `{ "boardIds": ["003", "007"], "status": "sold" }` (estados válidos: `available`, `reserved`, `sold`). Devuelve `{ status, updated, counts }`.
- Reiniciar ronda: `{ "action": "reset" }`. Todas las tablas vuelven a `available`, la ronda sube 1 y el precio se conserva. Devuelve `{ round, pricePerBoard, currency, counts }`.

## Interfaz web y responsive

- **Celular (desde 320 px)**: una o dos tablas por fila según el ancho, números legibles en cada celda, botones de al menos 44 px de alto, sin desbordes horizontales y campos con texto de 16 px para evitar el zoom automático en iOS. La cabecera queda fija arriba y el resumen fijo abajo.
- **Barra de resumen fija**: muestra cantidad, precio unitario y total, el botón «Limpiar» y las acciones «Copiar», «WhatsApp» y «Reservar» (en escritorio: «Copiar resumen», «Compartir por WhatsApp», «Reservar selección»). En celular las acciones caben en una sola fila.
- **Tablas**: cuadrícula 5×5 con letras B-I-N-G-O y centro libre. Filtros: Todas, Disponibles, Reservadas, Vendidas. Solo las tablas `available` se pueden marcar (tocando la tarjeta o la casilla).
- **WhatsApp**: «Copiar resumen» copia un texto con IDs y total listo para WhatsApp. «Compartir por WhatsApp» abre `wa.me` con ese mismo texto. Tras reservar, el resumen de la última reserva queda disponible hasta limpiarlo o elegir otra tabla.
- **Administración**: botón «Administración» (visible en móvil y escritorio). En celular el panel se abre como hoja inferior. Permite ingresar el PIN, cambiar el precio, cambiar estados (`available` / `reserved` / `sold`) y reiniciar la ronda. El PIN solo vive en memoria del navegador: al recargar hay que ingresarlo otra vez.

## Probar en local

Con el servidor en marcha (`npm start`):

```bash
# 1. Salud (200) y motor de persistencia ("json" en local)
curl http://localhost:3000/api/health

# 2. Tablas y precio actual
curl http://localhost:3000/api/boards

# 3. Reservar dos tablas (200)
curl -X POST http://localhost:3000/api/boards/select \
  -H "Content-Type: application/json" \
  -d '{"boardIds":["001","002"]}'

# 4. Intentar una tabla ya reservada (409 con occupiedIds)
curl -i -X POST http://localhost:3000/api/boards/select \
  -H "Content-Type: application/json" \
  -d '{"boardIds":["002","003"]}'

# 5. Cambiar el precio (sustituye TU_PIN por el valor de tu .env)
curl -X PUT http://localhost:3000/api/admin/price \
  -H "Content-Type: application/json" \
  -H "X-Admin-PIN: TU_PIN" \
  -d '{"pricePerBoard":7.5}'

# 6. Persistencia: detén el servidor (Ctrl+C), arráncalo de nuevo y consulta
curl http://localhost:3000/api/boards
# "pricePerBoard" debe seguir en 7.5

# 7. Marcar como vendida y reiniciar ronda
curl -X POST http://localhost:3000/api/admin/boards/status \
  -H "Content-Type: application/json" \
  -H "X-Admin-PIN: TU_PIN" \
  -d '{"boardIds":["001"],"status":"sold"}'

curl -X POST http://localhost:3000/api/admin/boards/status \
  -H "Content-Type: application/json" \
  -H "X-Admin-PIN: TU_PIN" \
  -d '{"action":"reset"}'

# 8. La regla de producción: sin DATABASE_URL debe fallar con un mensaje claro
DATABASE_URL= NODE_ENV=production ADMIN_PIN=TU_PIN node src/server.js
```

En Windows con PowerShell, usa `curl.exe` o `Invoke-RestMethod`:

```powershell
Invoke-RestMethod -Method Put -Uri http://localhost:3000/api/admin/price `
  -Headers @{ "X-Admin-PIN" = "TU_PIN" } `
  -ContentType "application/json" `
  -Body '{"pricePerBoard":7.5}'
```

También puedes comprobar la persistencia desde el navegador: abre el panel de Administración, guarda un precio, recarga la página (F5) y verifica que la cabecera muestra el nuevo precio.

## Subir a GitHub

El repositorio ya incluye `.gitignore`, que excluye `node_modules/`, `.env`, `.env.*` (salvo `.env.example`), `data/`, `*.tmp`, `*.pid`, `*.log` y `logs/`. `package-lock.json` sí se sube (Render lo necesita para `npm ci`).

El commit inicial ya está en la rama `main`. Crea en GitHub un repositorio vacío (sin README ni `.gitignore`) y luego conecta y sube:

```bash
git remote add origin https://github.com/TU_USUARIO/gameover-bingo-v2.git
git push -u origin main
```

Si prefieres comprobar el contenido antes de subir:

```bash
git status               # debe salir vacío: todo está en el commit
git ls-files | grep -E "(^|/)\.env$|^data/|node_modules" || echo "OK: sin archivos sensibles ni dependencias"
```

Si el repositorio de GitHub ya se creó con un README, haz primero `git pull --rebase origin main` y luego `git push -u origin main`.

Antes de subir, comprueba que no haya secretos en el código:

```bash
# No debe encontrar ningún PIN asignado en public/ ni en src/
grep -rnE "ADMIN_PIN[[:space:]]*=" public src || echo "OK: sin ADMIN_PIN asignado en public/ ni src/"
# public/ no debe mencionar el PIN de administración
grep -rni "admin_pin" public || echo "OK: public/ no menciona ADMIN_PIN"
# Nada sensible ni dependencias versionadas
git ls-files | grep -E "^\.env$|^data/|node_modules" || echo "OK: sin .env, data/ ni node_modules versionados"
```

En PowerShell: `git ls-files | Select-String -Pattern "^\.env$|^data/|node_modules"`.

## Desplegar en Render (Web Service)

Render ejecuta el servicio con `NODE_ENV=production` y define `PORT`. El disco local de los servicios gratuitos es efímero, por eso la app usa PostgreSQL en Render y no arranca sin `DATABASE_URL`.

### Opción A: Blueprint (recomendada, usa `render.yaml`)

El archivo `render.yaml` crea el Web Service (`gameover-bingo-v2`, plan free) y una base Render Postgres (`gameover-bingo-db`, plan free) en la misma región, y conecta `DATABASE_URL` con la URL interna.

1. Sube el repositorio a GitHub (pasos anteriores).
2. En el panel de Render: **New + → Blueprint** y conecta el repositorio.
3. Render muestra los recursos de `render.yaml`. Escribe el valor de `ADMIN_PIN` (un PIN propio, distinto al de prueba). Ese valor no está en el repositorio: `render.yaml` lo marca con `sync: false`.
4. Pulsa **Apply**. Render crea la base, el servicio, instala con `npm ci --omit=dev`, arranca con `npm start` y comprueba la salud en `/api/health`.
5. Abre `https://TU-SERVICIO.onrender.com/api/health`. Debe responder `200` con `"status":"ok"` y `"storage":"postgres"`.

`render.yaml` usa la región `oregon` y `CURRENCY=USD`, `DEFAULT_PRICE=5`. Puedes cambiar esos valores antes de aplicar. La base gratuita de Render caduca a los 30 días de creada: para un uso permanente, pásala a un plan de pago o usa otra base PostgreSQL (Neon, Supabase, etc.) y define su URL externa en `DATABASE_URL` (la app activa SSL sola).

### Opción B: Web Service manual

1. Crea la base: **New + → Postgres** (misma región que el servicio). Al terminar, abre la base en **Connect** y copia la **Internal Database URL**.
2. Crea el servicio: **New + → Web Service**, conecta tu repositorio de GitHub y configura:
   - **Language / Runtime**: Node
   - **Build Command**: `npm ci --omit=dev`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
   - **Plan**: Free (o el que prefieras)
3. En **Environment → Environment Variables** agrega:

   | Variable | Valor |
   | --- | --- |
   | `ADMIN_PIN` | Tu PIN propio (no uses el de prueba ni el de `.env.example`). |
   | `DATABASE_URL` | La **Internal Database URL** de tu Render Postgres. |
   | `DATABASE_SSL` | `false` (URL interna de Render). |
   | `CURRENCY` | Opcional, por defecto `USD`. |
   | `DEFAULT_PRICE` | Opcional, por defecto `5`. |

   No hace falta definir `NODE_ENV` ni `PORT`: Render los establece solo.
4. Pulsa **Create Web Service** y espera a que el deploy quede en **Live**.

### Verificar el despliegue en Render

```bash
# 1. Salud (200) y persistencia en PostgreSQL
curl https://TU-SERVICIO.onrender.com/api/health

# 2. Tablas y precio
curl https://TU-SERVICIO.onrender.com/api/boards

# 3. Cambiar el precio (sustituye TU_PIN y la URL)
curl -X PUT https://TU-SERVICIO.onrender.com/api/admin/price \
  -H "Content-Type: application/json" \
  -H "X-Admin-PIN: TU_PIN" \
  -d '{"pricePerBoard":8}'

# 4. En el panel de Render: Manual Deploy → Restart service
# 5. El precio debe seguir en 8 (vive en PostgreSQL, no en el disco local)
curl https://TU-SERVICIO.onrender.com/api/boards
```

También puedes reservar tablas desde el celular, recargar la página y confirmar que el estado se conserva. En el plan gratuito el servicio se duerme tras un rato sin tráfico; la primera petición puede tardar unos segundos.

## Uso con PostgreSQL

1. Crea una base de datos (Render Postgres, local o gestionada).
2. Define en `.env` o en el entorno:

   ```env
   DATABASE_URL=postgres://usuario:password@host:5432/base
   # DATABASE_SSL=true   # opcional; si se omite, se activa solo en hosts no locales
   ```

3. Arranca con `npm start`. Las tablas `bingo_settings` y `bingo_boards` se crean solas y, si están vacías, se siembran las 60 tablas con el precio inicial de `DEFAULT_PRICE`.

Mismo comportamiento y misma API que con el archivo JSON. `GET /api/health` muestra `"storage": "postgres"` cuando está activo.

## Estructura del proyecto

```text
.
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── render.yaml             # Blueprint de Render (web + PostgreSQL)
├── README.md
├── public/
│   ├── index.html          # Vista pública y panel de administración
│   ├── app.js              # Selección, total, WhatsApp, administración
│   └── styles.css          # Estilos mínimos y responsive (móvil y escritorio)
└── src/
    ├── app.js              # Express: Helmet, CORS opcional, estáticos, errores
    ├── server.js           # Punto de entrada (escucha en 0.0.0.0:PORT) y apagado ordenado
    ├── config/
    │   ├── env.js          # Lectura y validación de variables de entorno
    │   └── constants.js    # Cantidad de tablas, estados, límites
    ├── routes/
    │   ├── index.js        # Router /api
    │   ├── public.js       # /health, /boards, /boards/select
    │   └── admin.js        # /admin (protegido con X-Admin-PIN)
    ├── controllers/        # Validación de peticiones y respuestas HTTP
    │   ├── healthController.js
    │   ├── boardsController.js
    │   └── adminController.js
    ├── services/
    │   ├── boardService.js    # Reserva atómica, estados, ronda
    │   ├── boardGenerator.js  # Generación y validación de tablas 5×5
    │   └── pricing.js         # Validación de precio y cálculo de totales
    ├── repositories/
    │   ├── index.js           # Fábrica: JSON o PostgreSQL según DATABASE_URL
    │   ├── json/
    │   │   ├── jsonFileStore.js      # Escritura atómica y cola de exclusión
    │   │   └── jsonRepositories.js
    │   └── postgres/
    │       ├── postgresPool.js       # Pool, SSL automático y esquema SQL
    │       └── postgresRepositories.js
    ├── middleware/
    │   ├── requireAdminPin.js  # Autenticación por cabecera X-Admin-PIN
    │   └── errorHandler.js     # 404 y errores centralizados en JSON
    ├── errors/AppError.js
    └── utils/
        ├── asyncHandler.js
        └── validation.js
```

## Seguridad y reglas

- 60 tablas fijas con IDs `001`–`060` (`BOARD_COUNT` en `src/config/constants.js`). Las tablas se siembran una sola vez.
- Reservar es todo o nada: si una tabla solicitada está ocupada, no se reserva ninguna y se responde `409`.
- Una reserva no caduca sola. El administrador la pasa a `sold`, la libera a `available` o reinicia la ronda (todo vuelve a `available`, ronda + 1, mismo precio).
- El panel web no guarda el PIN en `localStorage` ni `sessionStorage`; al recargar la página hay que ingresarlo otra vez.
- Helmet aplica una CSP estricta sin scripts ni estilos inline. CORS solo se activa si se define `CORS_ORIGIN`.
- En producción usa siempre HTTPS (Render lo da por defecto): el PIN viaja en la cabecera `X-Admin-PIN`.

## Solución de problemas

- **«DATABASE_URL es obligatorio en producción y en Render»**: define `DATABASE_URL` en las variables de entorno del servicio, o usa `NODE_ENV=development` solo en tu equipo.
- **«Configuración inválida: ADMIN_PIN es obligatorio…»**: falta `ADMIN_PIN` o tiene menos de 4 caracteres. Defínelo en el panel de Render o en `.env`.
- **El deploy falla al conectar la base**: revisa que la base y el servicio estén en la misma región y que uses la URL interna (`DATABASE_SSL=false`). Si usas una base externa, la URL debe incluir `sslmode=require` o dejar `DATABASE_SSL` vacío/`true`.
- **Error `relation "bingo_settings" does not exist`**: el usuario de la base necesita permiso para crear tablas. La app crea el esquema al arrancar.
