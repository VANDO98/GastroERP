import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import { db, initDatabase } from './db/database.js';
import { seedDatabaseIfEmpty } from './db/seed.js';
import { createApiRouter } from './routes/api.js';
import { verifyToken } from './auth/authService.js';

dotenv.config();

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);

const allowedOriginsRaw = (process.env.ALLOWED_ORIGINS || '').trim();
const corsOrigin = allowedOriginsRaw
  ? allowedOriginsRaw.split(',').map(o => o.trim()).filter(Boolean)
  : '*';

// Cabeceras básicas de seguridad HTTP
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Habilitar CORS (configurable vía ALLOWED_ORIGINS en hosting público; por defecto LAN '*')
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '5mb' }));

// Configurar WebSockets para tiempo real (KDS de cocina y Mesas)
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']
  }
});

// Inicializar y sembrar BD si está vacía
initDatabase();
seedDatabaseIfEmpty();

// Middleware de autenticación para Socket.io si require_auth está activado en SQLite
io.use((socket, next) => {
  try {
    const row = db.prepare('SELECT require_auth FROM security_config WHERE id = ?').get('current') as
      | { require_auth: number }
      | undefined;
    const requireAuth = Boolean(row?.require_auth);
    if (!requireAuth) return next();

    const token = String(socket.handshake.auth?.token || '').trim();
    const user = verifyToken(token);
    if (!user) {
      return next(new Error('No autorizado'));
    }
    (socket.data as any).user = user;
    return next();
  } catch (err: any) {
    return next(err);
  }
});

// Guardar referencia a io para su uso en rutas
app.set('io', io);

// Montar rutas de la API REST
app.use('/api', createApiRouter(io));

// Manejador de eventos WebSocket
io.on('connection', (socket) => {
  console.log(`[Socket.io] Dispositivo conectado: ${socket.id}`);

  // Evento cuando se despacha un pedido desde cocina KDS
  socket.on('kds:item_dispatched', (data) => {
    io.emit('kds:item_dispatched', data);
  });

  // Notificación de nuevo pedido
  socket.on('order:new', (order) => {
    io.emit('order:created', order);
  });

  socket.on('disconnect', () => {
    console.log(`[Socket.io] Dispositivo desconectado: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`=======================================================`);
  console.log(`🚀 Servidor ERP Local Activo en Puerto: ${PORT}`);
  console.log(`📡 Sincronización en tiempo real vía WebSockets: OK`);
  console.log(`💾 Base de datos SQLite inicializada: data/erp_database.sqlite`);
  console.log(`=======================================================`);
});

