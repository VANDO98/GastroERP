# 🍽️ GastroERP — POS, KDS, Inventario FIFO, Reportes Inteligentes y Bóveda SQLCipher

> **Plataforma Integral de Punto de Venta (POS), Pantalla de Cocina/Barra (KDS), Recetas BOM, Inventario Valorizado FIFO, Reportes Gerenciales (BCG / ABC / ROP) y Seguridad Cifrada con SQLCipher 4 y WebSockets.**

---

## 🌟 Descripción General

**GastroERP** es una solución de código abierto diseñada para restaurantes, fuentes de soda, juguerías, cafeterías, heladerías y pastelerías.

Su arquitectura es **100% agnóstica, local-first y dirigida por base de datos**: mesas, zonas, líneas de carta, categorías, recetas finales, subrecetas base, presentaciones de compra, insumos, toppings y métricas operativas residen en **SQLite cifrado con SQLCipher 4** (`data/erp_database.sqlite`), sincronizando cambios en tiempo real entre caja, barra y salón mediante **Socket.io**.

> **¿Cómo funciona al descargar este repositorio público?**  
> El archivo `.gitignore` excluye por completo `data/`, `.env`, respaldos y claves. Quien clone el proyecto parte con su carpeta `data/` limpia: al arrancar por primera vez, el sistema le pide definir **su propia Contraseña Maestra**, genera **su propia base de datos cifrada SQLCipher** con datos iniciales de demostración listos para usar y entrega **su propio Código de Emergencia**. Nadie comparte ni expone datos privados de otro negocio.

---

## 🚀 Módulos del Sistema

### 1. 🛒 Punto de Venta (POS) Táctil & Control Operativo
- **Apertura Obligatoria de Caja:** impide emitir comandas a barra o registrar cobros mientras no exista un turno abierto en **Historial de Ventas & Caja Z** (validado en UI, contexto y backend `400 CASH_SHIFT_CLOSED`).
- **Salón, Unir Mesas y Traslado Seguro:** mapa visual por zonas (`Salón`, `Terraza`, `Barra`, `Para Llevar`), unión temporal de mesas con liberación automática al cobrar y traslado de cuenta entre mesas libres con advertencia si la mesa origen está unida.
- **Modo 86 por Producto:** pausa y reactivación inmediata de platos agotados durante el turno sin entrar a Recetas (`PATCH /api/menu-config/products/:productId/active`).
- **Ranuras Variables, Toppings Maestros y Cobros:** selección de variantes vinculadas a categorías de inventario, empaques descartables, pre-cuenta, división de cuenta y cobro en Efectivo, Yape/Plin, Tarjeta o Mixto.

### 2. ⏱️ Kitchen Display System (KDS) en Tiempo Real
- Recepción instantánea de comandas por WebSockets con alertas de meta operativa (`< 3 min`).
- Control por estación (`Barra Fría` / `Cocina`), alternancia entre fruta fresca o pulpa congelada de rescate y modo **Solo visualización** automático para rol `Mozo`.

### 3. 📋 Ingeniería de Menú, Recetas (BOM) & Subrecetas Base
- Recetas finales y subrecetas semielaboradas (`SUB-xxx`) con separación de insumos comestibles y descartables de despacho.
- Cálculo de *Food Cost* neto y total en vivo junto a la infografía isométrica `<ColorFigure />`.

### 4. 📦 Inventario Maestro, Presentaciones & Kárdex Valorizado (FIFO)
- Vista rápida lateral (*Quick Drawer*) y editor completo de insumos con presentaciones de compra, costo mínimo/máximo/promedio ponderado, unidad de control, categoría con herencia de *Lead Time* / vida útil y alertas de perecibilidad.
- Costeo cronológico por lotes (FIFO), órdenes de producción (`OP-xxxx`), mermas operativas, compras rápidas (móvil), facturas ERP, órdenes de compra (OC) y directorio de proveedores.

### 5. 📈 Reportes Inteligentes & Exportación Multi-formato
- **Ventas & Ingeniería de Menú (Matriz BCG Gastronómica):** P&L con COGS FIFO, IGV, arqueo Caja Z, canales, franjas horarias y clasificación de platos (**Estrella**, **Caballito**, **Rompecabezas**, **Perro**) con leyenda explicativa.
- **Demanda (ABC) & Stock Mínimo (ROP):** cálculo de punto de reposición y stock máximo de frescura configurable usando nivel de servicio `Z`, *Lead Time* y vida útil (por categoría o manual por insumo), con semáforo de historial y aplicación directa de mínimos sugeridos.
- **Inventario FIFO & Mermas** y **Compras, Proveedores & IGV**, exportables a **Excel (`.xlsx`)**, **CSV plano** y **PDF imprimible**.

---

## 🔐 Seguridad, Bóveda SQLCipher y Matriz RBAC

- **Cifrado en Reposo (*Envelope Encryption*):** `better-sqlite3-multiple-ciphers` (SQLCipher 4) cifra el archivo SQLite en disco mediante una clave aleatoria de 256 bits (**DEK**), protegida en `data/vault.key.json` en dos ranuras independientes (`scrypt` + `AES-256-GCM`):
  - **Contraseña Maestra** (uso diario y rotación local sin cambiar datos).
  - **Código de Emergencia** (24 caracteres generados criptográficamente al inicializar).
- **Bóveda en Memoria (RAM):** tras cada reinicio del servidor, las rutas `/api/*` permanecen selladas (`503 VAULT_LOCKED`) hasta que se desbloquea en RAM desde `localhost`.
- **Acceso Usuario + PIN:** selector táctil de perfil + PIN (`4–8` dígitos) que permite incluso PINs coincidentes entre trabajadores sin colisión de identidad y *rate-limit* temporal independiente por cuenta e IP (`429 + Retry-After`).
  - *PINs demo iniciales tras la primera instalación:* `1234` (**Admin**), `2222` (**Caja**), `3333` (**Mozo**), `4444` (**Barra**). Cámbialos desde **Configuración → Seguridad & Respaldos**.
- **Endurecimiento OWASP ASVS:** cookies `HttpOnly; SameSite=Strict` revocables individualmente o en lote por WebSocket en tiempo real, protección CSRF (`X-Requested-With` + `Origin`), cabeceras HTTP (`CSP`, `X-Frame-Options: DENY`, `COOP`), validación estricta de payloads, respaldos cifrados en vivo (`VACUUM INTO`) y bitácora de auditoría.

### Matriz de Roles RBAC (UI + Backend `requireRoles`)

| Módulo / Acción operativa | 👑 Admin | 💵 Caja | 🧑‍🍳 Mozo | 🥤 Barra |
| :--- | :---: | :---: | :---: | :---: |
| **POS — Tomar pedidos, enviar a barra (con caja abierta), pre-cuenta** | ✅ | ✅ | ✅ | ❌ |
| **POS — Cobrar cuenta / Anular ítems ya enviados a barra** | ✅ | ✅ | ❌ | ❌ |
| **POS — Modo 86 (pausar/reactivar platos agotados)** | ✅ | ✅ | ❌ | ✅ |
| **KDS Barra — Ver cola de preparación** | ✅ | ✅ | 👀 *(solo ver)* | ✅ |
| **KDS Barra — Despachar ítems / Deshacer / Cambiar pulpa** | ✅ | ✅ | ❌ | ✅ |
| **Historial de Ventas & Caja Z (turnos, movimientos, arqueo)** | ✅ | ✅ | ❌ | ❌ |
| **Producción, Mermas & Stock Mínimo operativo** | ✅ | ✅ | ❌ | ✅ |
| **Compras Rápidas (Móvil) y Facturas de Compra** | ✅ | ✅ | ❌ | ❌ |
| **Recetas BOM, Toppings, Combos, Insumos, Kárdex, OC, Proveedores** | ✅ | ❌ | ❌ | ❌ |
| **Reportes Inteligentes (BCG, ABC/ROP, Rentabilidad)** | ✅ | ❌ | ❌ | ❌ |
| **Configuración, Usuarios/PINs, Bóveda SQLCipher, Sesiones, Backups** | ✅ | ❌ | ❌ | ❌ |

---

## 🎨 Experiencia Visual & Widgets 3D (`Colorfigures`)

- **Tres modos de tema (barra superior y Ajustes → Apariencia):** **Día (`light`)**, **Noche (`dark`)** y **Papel & Tinta (`theme-paper`)** con tipografía `Bricolage Grotesque` + `DM Mono` y **5 paletas frutales dinámicas** (`Papaya`, `Mango`, `Menta`, `Arándano` y `Chicha`).
- **Iconografía (`SodaIcons`) e Infografías `<ColorFigure />`:** `foodCostCup`, `blenderTimer`, `sodaTable` y `cupSizes`.

---

## 🛠️ Tecnologías Empleadas

| Capa | Tecnología | Propósito |
| :--- | :--- | :--- |
| **Frontend** | React 19 + TypeScript | Interfaz modular reactiva y tipada |
| **Estilos & Visualización** | Tailwind CSS 3 + Motor Colorfigures SVG | Temas Día/Noche/Papel, paletas dinámicas y widgets isométricos 3D |
| **Bundler** | Vite 8 | Servidor de desarrollo y compilación optimizada |
| **Backend** | Node.js + Express 5 | API REST, RBAC, sesiones `HttpOnly` y seguridad HTTP |
| **Tiempo Real** | Socket.io 4 | Sincronización instantánea POS/KDS y expulsión de sesiones revocadas |
| **Base de Datos & Cifrado** | SQLCipher 4 (`better-sqlite3-multiple-ciphers`, WAL) | Almacenamiento ACID cifrado en disco + *Envelope Encryption* en RAM |
| **Linting & Auditoría** | `oxlint` + Smoke Test E2E | Verificación estática y pruebas automatizadas de seguridad (`15/15`) |

---

## ⚙️ Arquitectura del Proyecto

```
├── data/                                    # Persistencia local cifrada (.gitignore, privada por instalación)
│   ├── erp_database.sqlite                  # Base de datos cifrada SQLCipher 4 (se crea al configurar bóveda)
│   └── vault.key.json                       # Sobres AES-256-GCM con Contraseña Maestra + Código de Emergencia
├── scripts/
│   ├── iniciar-gastroerp.ps1                # Lanzador Windows (puertos, salud /api/vault/status y logs)
│   └── detener-gastroerp.ps1                # Cierre limpio de procesos locales
├── server/
│   ├── auth/
│   │   └── authService.ts                   # Hash scrypt de PINs, sesiones HttpOnly y utilidades de cookies
│   ├── db/
│   │   ├── database.ts                      # Apertura SQLCipher en RAM, migración atómica y esquema SQLite
│   │   ├── seed.ts                          # Datos iniciales al crear una instalación desde cero
│   │   └── seed_linked_subrecipes.ts        # Sembrado idempotente de subrecetas base enlazadas
│   ├── routes/
│   │   └── api.ts                           # Endpoints REST con RBAC, sesiones, respaldos VACUUM INTO y caja
│   ├── scripts/
│   │   ├── migrate_to_sqlcipher.ts          # Utilidad CLI para migración manual aislada
│   │   └── security_audit_smoke.ts          # Smoke test E2E de cifrado, RBAC, sesiones y caja cerrada
│   ├── security/
│   │   ├── auditLogger.ts                   # Bitácora inmutable con sanitización de secretos
│   │   ├── rateLimiter.ts                   # Bloqueo temporal progresivo anti fuerza bruta
│   │   ├── validators.ts                    # Validadores estrictos REST y WebSocket
│   │   └── vaultService.ts                  # Envelope Encryption (scrypt + AES-256-GCM) y rotación de clave
│   └── index.ts                             # Servidor Express + Socket.io + rutas /api/vault/* (puerto 3080)
├── src/
│   ├── components/                          # Módulos POS, KDS, Recetas, Insumos, Reportes, Ajustes, Bóveda
│   ├── context/AppContext.tsx               # Estado global, FIFO, caja, permisos y sincronización en vivo
│   ├── lib/                                 # Colorfigures, analyticsEngine (BCG/ABC/ROP) y reportExporter
│   ├── services/apiService.ts               # Cliente REST (credentials: include + anti-CSRF) y Socket.io
│   └── types/index.ts                       # Tipos TypeScript compartidos
├── Iniciar-GastroERP.bat                    # Acceso directo en Windows para iniciar el ERP
├── Detener-GastroERP.bat                    # Acceso directo en Windows para detener el ERP
├── .env.example                             # Plantilla de configuración de puertos (5180 / 3080)
└── package.json                             # Scripts y dependencias
```

---

## 🚀 Puesta en Marcha Local (Nueva Instalación o Uso Diario)

### Opción Rápida (Doble clic en Windows)
1. Haz doble clic en **`Iniciar-GastroERP.bat`** en la raíz del proyecto (o ejecuta `npm run launch`).
   - Verifica puertos libres según `.env`, inicia Backend (`3080`) y Frontend (`5180`), y abre `http://localhost:5180`.
2. Para detener ambos servidores desde fuera, haz doble clic en **`Detener-GastroERP.bat`** (o ejecuta `npm run stop`).

### Instalación Manual Paso a Paso
1. **Requisitos:** **Node.js** v18+ y **npm** v9+.
2. **Clonar e instalar dependencias:**
   ```bash
   git clone https://github.com/VANDO98/GastroERP.git
   cd GastroERP
   npm install
   ```
3. **Configurar puertos locales (opcional):**
   ```bash
   cp .env.example .env
   ```
   *(Por defecto utiliza `5180` para frontend y `3080` para backend para evitar colisiones con `5173`/`3000`.)*
4. **Iniciar Backend (`3080`) y Frontend (`5180`):**
   ```bash
   npm run server
   # En otra terminal:
   npm run dev
   ```
5. **Primera apertura en `http://localhost:5180`:**
   - Verás la pantalla **Crear Bóveda Cifrada**: define tu **Contraseña Maestra** (≥ 10 caracteres).
   - Copia o imprime el **Código de Emergencia** único que se mostrará una sola vez.
   - Selecciona un usuario (`Administrador`, PIN inicial `1234`) y cambia los PINs demo en **Configuración → Seguridad & Respaldos**.

---

## 🧪 Compilación, Lint y Auditoría de Seguridad

```bash
# 1. Compilar TypeScript y bundle de producción
npm run build

# 2. Linter estático en frontend y backend
npx oxlint src server

# 3. Smoke test de seguridad E2E sobre directorio aislado (sin tocar data/ real)
# PowerShell:
# $env:GASTRO_DATA_DIR="./tmp_smoke"; $env:SMOKE_PORT="3095"; npx tsx server/scripts/security_audit_smoke.ts
```

---

## 🌐 Operación en Red Local (LAN) vs. Internet

- **Privacidad en Git:** `.gitignore` mantiene fuera `data/`, `*.sqlite*`, `vault.key.json`, `.env*`, claves y logs. Cada copia del repositorio crea su propia base cifrada local.
- **Red Local (On-Premise):** conecta tablets de mozos y pantalla KDS mediante la IP LAN del servidor (`http://192.168.1.X:5180`), manteniendo las rutas críticas de la bóveda (`setup`, `unlock`, `rotate-password`, `reset-admin-pin`) restringidas únicamente a `localhost`.
- **Acceso Remoto / HTTPS:** si expones el sistema fuera de tu red local, utiliza **Tailscale** o **Cloudflare Tunnel** (con terminación TLS/HTTPS) en lugar de abrir puertos del router sin cifrado de transporte.

---

## 📄 Licencia

Proyecto distribuido bajo licencia **MIT**.
