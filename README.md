# 🍽️ GastroERP - Sistema Modular de POS, KDS y Gestión Gastronómica

> **Plataforma Integral de Punto de Venta (POS), Pantalla de Cocina (KDS), Producción con Subrecetas y Control de Costos (ERP) con arquitectura dinámica sobre SQLite y WebSockets.**

---

## 🌟 Descripción General

**GastroERP** es una solución de código abierto orientada a restaurantes, fuentes de soda, juguerías, cafeterías, heladerías y pastelerías.

Su arquitectura es **100% agnóstica y dirigida por base de datos**: las mesas del salón, líneas de despacho, categorías, recetas finales, subrecetas base, insumos, presentaciones con descartables y temas visuales se gestionan y persisten directamente en **SQLite** (`data/erp_database.sqlite`), sincronizando cambios al instante entre múltiples dispositivos mediante **WebSockets**.

---

## 🚀 Módulos del Sistema

### 1. 🛒 Punto de Venta (POS) Táctil & Salón de Mesas
- **Salón Sincronizado con BD:** las mesas en POS reflejan únicamente lo configurado en Administración (conservando temporalmente una mesa huérfana solo si tiene cuenta abierta pendiente de cobro).
- **Pedidos para Llevar & Delivery:** creación dinámica de tickets de mostrador con control automático o manual de empaques descartables.
- **Ranuras Dinámicas a Elección (*Flavor/Option Slots*):** selección obligatoria u opcional de variantes (ej. *Sabores de Helado*, *Tipo de Pan*, *Frutas*) vinculadas a categorías maestras de inventario.
- **Presentaciones y Toppings Maestros:** deducción automática de descartables por presentación y adicionales con descuento exacto por gramaje/unidad.

### 2. ⏱️ Kitchen Display System (KDS) en Tiempo Real
- Recepción instantánea de comandas por WebSockets (`Socket.io`) sin recargar la página.
- **Temporizador visual e inteligencia de insumo:** control en barra/cocina para alternar entre fruta fresca o pulpa congelada de rescate en bebidas seleccionadas.
- Marcado ágil de pedidos listos con transición automática de estado hacia caja (`Por Cobrar`).

### 3. 📋 Ingeniería de Menú, Recetas (BOM) & Subrecetas Base
- **Recetas Finales y Subrecetas Base (`SUB-xxx`):** desglose separado entre insumos comestibles de salón y descartables de despacho.
- **Subrecetas Enlazadas en Ambos Sentidos:** cada subreceta base definida en carta posee su BOM de materias primas y enlaza su `recipe_id` al insumo semielaborado en almacén; además, las subrecetas quedan automáticamente excluidas del catálogo público de venta en POS.
- **Calculadora de Food Cost en Vivo:** costo neto vs. costo total con empaques, meta recomendada (30% FC) y piso de quiebre (45% FC).

### 4. 📦 Inventario Maestro & Kárdex Valorizado (FIFO)
- Control de materias primas, subrecetas, consumibles y descartables (`kg`, `L`, `und`) con alertas de stock mínimo.
- **Costeo por Lotes (FIFO):** salidas valorizadas cronológicamente y recálculo dinámico del costo promedio ponderado.

### 5. 💼 Compras, Proveedores & Órdenes de Compra (OC)
- Directorio de proveedores, emisión de Órdenes de Compra y canje directo a facturas/boletas con impacto en el Kárdex.

### 6. 🏭 Órdenes de Producción & Control de Mermas
- Transformación de materias primas en subrecetas terminadas por lote (`OP-xxxx`), descontando insumos crudos por FIFO e ingresando el lote producido al almacén destino.
- Exclusión automática de descartables durante la producción (su consumo se reserva para el POS).
- Registro de mermas operativas con impacto monetario.

### 7. 📊 Historial de Ventas & Auditoría de Costos
- Reporte de tickets cobrados con desglose de método de pago, COGS real unitario, balance de empaques, ganancia bruta y `% Food Cost` ponderado.

---

## 🎨 Experiencia Visual & Widgets 3D (`Colorfigures`)

La rama `feat/colorfigures-ui-widgets` incorpora una capa visual didáctica y editorial:

- **Tres modos de tema configurables (barra superior y Ajustes -> Apariencia):**
  - **Modo Día (`light`)**
  - **Modo Noche (`dark`)**
  - **Papel & Tinta (`theme-paper`)**: estética editorial con tipografía `Bricolage Grotesque` + `DM Mono` y **5 paletas frutales dinámicas** (`Papaya`, `Mango`, `Menta`, `Arándano` y `Chicha`) que actualizan acentos y contraste automáticamente.
- **Iconografía Ilustrada (`SodaIcons`):** conjunto de 13 iconos SVG vectoriales personalizados para barra, cocina, insumos y menú.
- **Infografías Isométricas 3D `<ColorFigure />`:**
  - `foodCostCup` (**Recetas**): vaso en rayos X que ilustra en capas sólidas el `% de Food Cost` por insumo y en la zona superior translúcida el `% de Margen Bruto` (o el 100% de composición de costos en subrecetas base).
  - `blenderTimer` (**KDS**): licuadora animada vinculada al estado y tiempo de preparación de la comanda.
  - `sodaTable` y `cupSizes` (**POS**): mesas isométricas interactivas en el salón y selector visual de presentaciones/tamaños.

---

## 🛠️ Tecnologías Empleadas

| Capa | Tecnología | Propósito |
| :--- | :--- | :--- |
| **Frontend** | React 19 + TypeScript | Interfaz modular reactiva y tipada |
| **Estilos & Visualización** | Tailwind CSS 3 + Motor Colorfigures SVG | Temas Día/Noche/Papel, paletas dinámicas y widgets isométricos 3D |
| **Bundler** | Vite 8 | Servidor de desarrollo y compilación optimizada (`~217 KB` gzip) |
| **Backend** | Node.js + Express 5 | API REST y persistencia transaccional |
| **Tiempo Real** | Socket.io 4 | Sincronización instantánea entre POS, KDS y Administración |
| **Base de Datos** | SQLite (`better-sqlite3`, modo WAL) | Almacenamiento local ACID en archivo único sin dependencias externas |
| **Linting** | `oxlint` | Verificación rápida de código TypeScript/React |

---

## ⚙️ Arquitectura del Proyecto

```
├── data/                              # Persistencia local SQLite (.gitignore, no versionada)
│   └── erp_database.sqlite            # Base de datos del negocio
├── server/                            # Servidor Backend (Express + Socket.io + SQLite)
│   ├── db/
│   │   ├── database.ts                # Esquema SQLite (WAL + foreign keys)
│   │   ├── seed.ts                    # Inicialización limpia si la BD está vacía
│   │   └── seed_linked_subrecipes.ts  # Sembrado idempotente de subrecetas base enlazadas
│   ├── routes/
│   │   └── api.ts                     # Endpoints REST (/api/bootstrap, mesas, inventario, ventas)
│   └── index.ts                       # Punto de entrada del servidor (puerto 3001)
├── src/
│   ├── components/
│   │   ├── ui/
│   │   │   ├── ColorFigure.tsx        # Contenedor SVG memorizado con caché e interpolación
│   │   │   └── SodaIcons.tsx          # Set de 13 iconos SVG ilustrados
│   │   └── *Module.tsx                # Módulos POS, KDS, Recetas, Inventario, Compras, etc.
│   ├── context/
│   │   └── AppContext.tsx             # Estado global, temas, FIFO y sincronización Socket.io
│   ├── lib/
│   │   └── colorfigures/              # Motor isométrico 3D (`engine.ts`) y figuras (`figures.ts`)
│   ├── services/
│   │   └── apiService.ts              # Cliente REST hacia /api
│   ├── types/
│   │   └── index.ts                   # Tipos TypeScript compartidos
│   ├── index.css                      # Variables CSS de temas y estilos Papel & Tinta
│   └── App.tsx                        # Layout principal
├── vite.config.ts                     # Proxy local /api y /socket.io hacia puerto 3001
└── package.json                       # Scripts y dependencias
```

---

## 🚀 Puesta en Marcha Local

### Prerrequisitos
- **Node.js** v18.0.0 o superior
- **npm** v9.0.0 o superior

### 1. Clonar e instalar dependencias
```bash
git clone <URL_DE_TU_REPOSITORIO>
cd <CARPETA_DEL_PROYECTO>
npm install
```

### 2. Iniciar el Servidor Backend (Puerto `3001`)
```bash
npm run server
```
*Si `data/erp_database.sqlite` no existe, el servidor inicializará las tablas automáticamente.*

Opcionalmente, para poblar y enlazar las subrecetas base de ejemplo sobre una BD ya inicializada:
```bash
npx tsx server/db/seed_linked_subrecipes.ts
```

### 3. Iniciar el Frontend (Puerto `5173`)
En otra terminal:
```bash
npm run dev
```

Abre `http://localhost:5173` en tu navegador. Otros dispositivos en la misma red local pueden conectarse mediante la IP LAN del equipo servidor (ej. `http://192.168.1.X:5173`).

### 4. Compilar para Producción y Validar
```bash
npm run build
npx oxlint src/lib/colorfigures src/components/ui
```

---

## 🔒 Seguridad, Privacidad y Despliegue (Local LAN vs. Hosting)

- **Privacidad en Git:** `.gitignore` excluye `data/`, `*.sqlite*`, `*.db`, `*.bak`, `.env*`, claves (`*.pem`, `*.key`), logs y carpetas locales de trabajo (`skills/`), manteniendo fuera datos operativos reales y credenciales.
- **Servidor Local (On-Premise):** ideal para operación en tienda (`S/ 0` en hosting, latencia mínima en POS/KDS y continuidad sin internet). Recomendaciones esenciales:
  - Operar en una **red Wi-Fi privada** separada de la red de clientes/invitados.
  - Conectar el equipo servidor a un **UPS** y programar copias de respaldo diarias de `data/erp_database.sqlite`.
  - Para acceso remoto desde fuera del local, **no abrir puertos en el router**: usar un túnel autenticado (como *Tailscale* o *Cloudflare Tunnel + Cloudflare Access*).
- **Hosting en la Nube:** dado que utiliza SQLite local y Socket.io continuo, requiere un **VPS o PaaS con disco persistente** (evitar *serverless* sin estado). Antes de exponerlo en internet público, se recomienda añadir autenticación de usuarios/PIN en `/api/*` y restringir `CORS` en `server/index.ts` al dominio autorizado.

---

## 📄 Licencia

Proyecto distribuido bajo licencia **MIT**.
