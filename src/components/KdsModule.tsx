import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Clock,
  Check,
  Flame,
  CheckCircle2,
  Bell,
  BellOff,
  RotateCcw
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { MeasurementUnit, OrderItem } from '../types';
import { ColorFigure } from './ui/ColorFigure';
import { SodaIcon } from './ui/SodaIcons';
import type { BlenderTimerData } from '../lib/colorfigures/figures';
import { getEffectiveBomMultiplier, getServingEmoji } from '../lib/servingHelpers';

const playKdsChime = () => {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0.08, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.2);
    });
  } catch {
    // ignore audio autoplay restrictions
  }
};

const formatBarMeasure = (qty: number, unit: MeasurementUnit): string => {
  if (unit === 'kg') {
    if (qty < 1) return `${Math.round(qty * 1000)}g`;
    return `${Number(qty.toFixed(2))}kg`;
  }
  if (unit === 'L') {
    if (qty < 1) return `${Math.round(qty * 1000)}ml`;
    return `${Number(qty.toFixed(2))}L`;
  }
  return `${Number(qty.toFixed(2))} und`;
};

const shortBarName = (fullName: string): string => {
  const lower = fullName.toLowerCase();
  if (lower.includes('papaya')) return 'Papaya';
  if (lower.includes('fresa')) return 'Fresas';
  if (lower.includes('piña') || lower.includes('pina')) return 'Piña';
  if (lower.includes('plátano') || lower.includes('platano')) return 'Plátano';
  if (lower.includes('mango')) return 'Mango';
  if (lower.includes('maracuyá') || lower.includes('maracuya')) return 'Maracuyá';
  if (lower.includes('lúcuma') || lower.includes('lucuma')) return 'Lúcuma';
  if (lower.includes('azúcar') || lower.includes('azucar')) return 'Azúcar';
  if (lower.includes('leche deslact')) return 'Leche Deslact.';
  if (lower.includes('leche fresca') || lower.includes('leche entera')) return 'Leche Entera';
  if (lower.includes('leche evaporada')) return 'Leche Evap.';
  if (lower.includes('huevo')) return 'Huevos';
  if (lower.includes('mantequilla')) return 'Mantequilla';
  if (lower.includes('fudge')) return 'Fudge';
  if (lower.includes('chantilly')) return 'Chantilly';
  if (lower.includes('mix batido') && lower.includes('waffle')) return 'Mix Waffles';
  if (lower.includes('queso edam')) return 'Queso Edam';
  if (lower.includes('jamón') || lower.includes('jamon')) return 'Jamón';
  if (lower.includes('pechuga pollo') || lower.includes('pollo')) return 'Pollo';
  if (lower.includes('mayonesa')) return 'Mayonesa';
  if (lower.includes('algarrobina')) return 'Algarrobina';
  if (lower.includes('cedron') || lower.includes('cedrón')) return 'Cedrón';
  if (lower.includes('hielo')) return 'Hielo';
  const words = fullName.replace(/\(.*?\)/g, '').trim().split(/\s+/);
  return words.slice(0, 2).join(' ');
};

const getBarEmoji = (ingId: string, ingName: string, customIcon?: string): string => {
  if (customIcon) return customIcon;
  const s = `${ingId} ${ingName}`.toLowerCase();
  if (s.includes('papaya')) return '🍈';
  if (s.includes('fresa')) return '🍓';
  if (s.includes('piña') || s.includes('pina')) return '🍍';
  if (s.includes('plátano') || s.includes('platano')) return '🍌';
  if (s.includes('mango')) return '🥭';
  if (s.includes('maracuy')) return '💛';
  if (s.includes('lucuma') || s.includes('lúcuma')) return '🟠';
  if (s.includes('azucar') || s.includes('azúcar')) return '🍚';
  if (s.includes('leche')) return '🥛';
  if (s.includes('fudge') || s.includes('chocolate') || s.includes('moka')) return '🍫';
  if (s.includes('huevo')) return '🥚';
  if (s.includes('mantequilla')) return '🧈';
  if (s.includes('queso')) return '🧀';
  if (s.includes('jamon') || s.includes('jamón') || s.includes('pollo')) return '🍗';
  if (s.includes('mayonesa')) return '🥫';
  if (s.includes('waffle')) return '🧇';
  if (s.includes('helado')) return '🍨';
  if (s.includes('pan')) return '🥖';
  if (s.includes('hielo')) return '🧊';
  return '🥄';
};

export const KdsModule: React.FC = () => {
  const {
    kdsOrders,
    markKdsItemsReady,
    markSingleKdsItemReady,
    recallLastKdsDispatch,
    kdsRecallCount,
    themeMode,
    brandHex,
    updateItemSourceType,
    ingredients,
    menuConfig,
    toppingsMaster,
    currentUser
  } = useApp();
  const canDispatchKds =
    !currentUser || currentUser.role === 'admin' || currentUser.role === 'caja' || currentUser.role === 'barra';
  const [currentTime, setCurrentTime] = useState<number>(Date.now());
  const [stationFilter, setStationFilter] = useState<'all' | 'fria' | 'caliente'>('all');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gastro_kds_sound') !== 'false';
    } catch {
      return true;
    }
  });
  const [showBarRecipe, setShowBarRecipe] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gastro_kds_show_recipe') !== 'false';
    } catch {
      return true;
    }
  });

  const toggleSound = () => {
    setSoundEnabled(prev => {
      const next = !prev;
      try {
        localStorage.setItem('gastro_kds_sound', String(next));
      } catch {
        // ignore storage errors
      }
      if (next) playKdsChime();
      return next;
    });
  };

  const toggleBarRecipe = () => {
    setShowBarRecipe(prev => {
      const next = !prev;
      try {
        localStorage.setItem('gastro_kds_show_recipe', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const productStationMap = useMemo(() => {
    const map = new Map<string, 'fria' | 'caliente'>();
    menuConfig.lines.forEach(line => {
      const lid = `${line.id} ${line.name}`.toLowerCase();
      const station: 'fria' | 'caliente' =
        lid.includes('caliente') || lid.includes('cocina') || lid.includes('plancha') || lid.includes('sandwich') || lid.includes('waffle')
          ? 'caliente'
          : 'fria';
      line.categories.forEach(cat => {
        cat.products.forEach(p => {
          map.set(p.id, station);
        });
      });
    });
    return map;
  }, [menuConfig]);

  const itemMatchesStation = (item: OrderItem): boolean => {
    if (stationFilter === 'all') return true;
    if (item.isCombo && item.comboItems) {
      return item.comboItems.some(ci => (productStationMap.get(ci.productId) || 'fria') === stationFilter);
    }
    return (productStationMap.get(item.productId) || 'fria') === stationFilter;
  };

  const totalPendingItemsCount = useMemo(
    () =>
      kdsOrders.reduce(
        (acc, ord) => acc + ord.items.filter(i => i.kitchenStatus !== 'entregado').length,
        0
      ),
    [kdsOrders]
  );

  const prevPendingRef = useRef<number>(totalPendingItemsCount);
  useEffect(() => {
    if (soundEnabled && totalPendingItemsCount > prevPendingRef.current) {
      playKdsChime();
    }
    prevPendingRef.current = totalPendingItemsCount;
  }, [totalPendingItemsCount, soundEnabled]);

  const allMenuProducts = useMemo(
    () => menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products)),
    [menuConfig]
  );

  // Actualizar temporizador cada segundo
  React.useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const getElapsedTimeSeconds = (sentAt?: string) => {
    if (!sentAt) return 0;
    const diff = Math.floor((currentTime - new Date(sentAt).getTime()) / 1000);
    return Math.max(0, diff);
  };

  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  interface FruitPulpPair {
    fruitId: string;
    fruitName: string;
    fruitEmoji: string;
    freshStock: string;
    freshNum: number;
    pulpId: string;
    pulpName: string;
    pulpStock: string;
    pulpNum: number;
    currentSource: 'fruta_fresca' | 'pulpa_rescate';
  }

  // Detectar frutas y semielaborados porcionados en el ítem (BOM o por nombre) con su respectiva pulpa y stock
  const getFruitPulpPairs = (item: OrderItem): FruitPulpPair[] => {
    const fruitIngs: typeof ingredients = [];

    if (item.recipeBom && item.recipeBom.length > 0) {
      item.recipeBom.forEach(b => {
        const ing = ingredients.find(i => i.id === b.ingredientId);
        if (
          ing &&
          (ing.category === 'frutas' ||
            ing.id.startsWith('sub-mix') ||
            ing.id.startsWith('sub-porcion') ||
            (ing.itemType === 'subreceta' &&
              (ing.id.includes('fruta') ||
                ing.id.includes('surtid') ||
                ing.id.includes('mango') ||
                ing.id.includes('fresa') ||
                ing.id.includes('papaya') ||
                ing.id.includes('pina'))) ||
            (ing.unit === 'kg' &&
              ing.itemType === 'insumo' &&
              (ing.name.toLowerCase().includes('fruta') ||
                ing.name.toLowerCase().includes('mango') ||
                ing.name.toLowerCase().includes('fresa') ||
                ing.name.toLowerCase().includes('papaya') ||
                ing.name.toLowerCase().includes('piña') ||
                ing.name.toLowerCase().includes('pina') ||
                ing.name.toLowerCase().includes('maracuyá') ||
                ing.name.toLowerCase().includes('plátano'))))
        ) {
          if (!fruitIngs.some(f => f.id === ing.id)) {
            fruitIngs.push(ing);
          }
        }
      });
    }

    // Inferencia dinámica por nombre si no tiene ingredientes de fruta explícitos en el BOM
    if (fruitIngs.length === 0) {
      const lower = item.name.toLowerCase();
      const matchedFruit = ingredients.find(i =>
        (i.category === 'frutas_verduras' || i.itemType === 'subreceta') &&
        (lower.includes(i.name.toLowerCase().split(' ')[0].toLowerCase()) ||
         (lower.includes('surtido') && (i.name.toLowerCase().includes('surtid') || i.name.toLowerCase().includes('mix'))))
      );
      if (matchedFruit && !fruitIngs.some(f => f.id === matchedFruit.id)) {
        fruitIngs.push(matchedFruit);
      }
    }

    const pairs: FruitPulpPair[] = [];

    fruitIngs.forEach(freshIng => {
      const lower = freshIng.name.toLowerCase();
      const idLower = freshIng.id.toLowerCase();

      // Buscar pulpa equivalente en inventario según categoría pulpas_congeladas y coincidencia semántica
      const fruitKeywords = ['surtid', 'mix', 'papaya', 'fresa', 'mango', 'piña', 'pina', 'maracuyá', 'maracuya', 'guanábana', 'lucuma', 'lúcuma'];
      const matchedKey = fruitKeywords.find(k => lower.includes(k) || idLower.includes(k));

      const pulpIng = matchedKey
        ? ingredients.find(i =>
            i.id !== freshIng.id &&
            (i.category === 'pulpas_congeladas' ||
              (i.itemType === 'subreceta' && i.name.toLowerCase().includes('pulpa')) ||
              i.id.startsWith('ing-pulpa-')) &&
            (i.name.toLowerCase().includes(matchedKey) || i.id.toLowerCase().includes(matchedKey))
          )
        : undefined;

      // Si la fruta no tiene contraparte de pulpa en inventario (ej. plátano), se consume 100% fresca y no se genera toggle
      if (!pulpIng) {
        return;
      }

      let fruitEmoji = '🍎';
      let shortFruitName = freshIng.name;

      if (idLower.includes('surtid') || idLower.includes('mix') || lower.includes('surtid')) {
        fruitEmoji = '🍹';
        shortFruitName = 'Mix Surtido';
      } else if (idLower.includes('fresa') || lower.includes('fresa')) {
        fruitEmoji = '🍓';
        shortFruitName = 'Fresa';
      } else if (idLower.includes('mango') || lower.includes('mango')) {
        fruitEmoji = '🥭';
        shortFruitName = 'Mango';
      } else if (idLower.includes('papaya') || lower.includes('papaya')) {
        fruitEmoji = '🍈';
        shortFruitName = 'Papaya';
      } else if (idLower.includes('pina') || lower.includes('pina') || lower.includes('piña')) {
        fruitEmoji = '🍍';
        shortFruitName = 'Piña';
      }

      // Fuente actual seleccionada para esta fruta individual
      const currentSource =
        item.selectedFruitSources?.[freshIng.id] ||
        item.selectedSourceType ||
        'fruta_fresca';

      pairs.push({
        fruitId: freshIng.id,
        fruitName: shortFruitName,
        fruitEmoji,
        freshStock: `${freshIng.stock} ${freshIng.unit}`,
        freshNum: freshIng.stock,
        pulpId: pulpIng.id,
        pulpName: pulpIng.name,
        pulpStock: `${pulpIng.stock} ${pulpIng.unit}`,
        pulpNum: pulpIng.stock,
        currentSource
      });
    });

    return pairs;
  };

  const isLight = themeMode !== 'dark';

  return (
    <div className={'flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col ' + (isLight ? 'bg-slate-100 text-slate-800' : 'bg-slate-950 text-slate-100')}>
      {/* Header KDS */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b ${isLight ? 'border-slate-300' : 'border-slate-800'}`}>
        <div>
          <div className="flex items-center gap-2">
            <span className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full font-bold border ${
              isLight ? 'bg-cyan-100 text-cyan-900 border-cyan-300' : 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30'
            }`}>
              KDS • Pantalla de Barra & Cocina
            </span>
            <span className={`text-xs ${isLight ? 'text-slate-600 font-semibold' : 'text-slate-400'}`}>
              Meta innegociable: &lt; 3 minutos por comanda
            </span>
          </div>
          <h2 className={`text-xl font-black mt-1 flex items-center gap-2 flex-wrap ${isLight ? 'text-slate-900' : 'text-white'}`}>
            <span>Comandas en Preparación</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-orange-500 text-white font-mono">
              {kdsOrders.length} activas
            </span>
            {!canDispatchKds && (
              <span className={`text-[11px] px-2.5 py-0.5 rounded-full border font-bold ${
                isLight
                  ? 'bg-sky-100 text-sky-900 border-sky-300'
                  : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
              }`}>
                Solo visualización (Mozo)
              </span>
            )}
          </h2>
        </div>

        {/* Filtros de Estación + Recall + Sonido + Toggle Receta + Leyenda Semafórica */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold">
          <div className={`inline-flex items-center p-0.5 rounded-xl border ${
            isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
          }`}>
            {[
              { id: 'all' as const, label: 'Todas' },
              { id: 'fria' as const, label: '🥤 Barra Fría' },
              { id: 'caliente' as const, label: '🔥 Cocina' }
            ].map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStationFilter(st.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  stationFilter === st.id
                    ? 'bg-orange-600 text-white shadow-sm'
                    : isLight
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {canDispatchKds && kdsRecallCount > 0 && (
            <button
              type="button"
              onClick={recallLastKdsDispatch}
              className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                isLight
                  ? 'bg-purple-50 hover:bg-purple-100 text-purple-900 border-purple-300'
                  : 'bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 border-purple-500/40'
              }`}
              title="Recuperar la última comanda marcada como lista"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Deshacer ({kdsRecallCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleSound}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1 transition-all cursor-pointer ${
              soundEnabled
                ? isLight
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : isLight
                ? 'bg-white text-slate-500 border-slate-300'
                : 'bg-slate-900 text-slate-400 border-slate-700'
            }`}
            title="Activar o silenciar timbre cuando entra una nueva comanda"
          >
            {soundEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Sonido ON' : 'Silencio'}</span>
          </button>

          <button
            type="button"
            onClick={toggleBarRecipe}
            className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              showBarRecipe
                ? isLight
                  ? 'bg-amber-100 text-amber-950 border-amber-400 shadow-sm'
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : isLight
                ? 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="Mostrar u ocultar receta rápida por unidad en barra"
          >
            <span>📖</span>
            <span>Receta Barra: {showBarRecipe ? 'ON' : 'OFF'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-emerald-500"></span>
            <span className={isLight ? 'text-slate-700' : 'text-slate-400'}>&lt; 2 min (A tiempo)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-amber-500"></span>
            <span className={isLight ? 'text-slate-700' : 'text-slate-400'}>2 - 3 min (Límite)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-rose-500 animate-ping"></span>
            <span className={isLight ? 'text-rose-700 font-black' : 'text-rose-400 font-black'}>&gt; 3 min (Alerta)</span>
          </div>
        </div>
      </div>

      {/* Grid de Comandas Activas */}
      {kdsOrders.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-12 text-center text-slate-500">
          <ColorFigure
            figureId="blenderTimer"
            progress={0}
            brandHex={brandHex}
            hand={true}
            fitKey="blender"
            data={{ elapsedSec: 0, status: 'idle', itemCount: 0, usesPulp: false } satisfies BlenderTimerData}
            className="w-40 h-32 mx-auto mb-2"
            ariaLabel="Licuadora de barra en espera"
          />
          <p className={`text-lg font-black ${isLight ? 'text-slate-800' : 'text-slate-300'}`}>Barra libre de comandas</p>
          <p className={`text-xs mt-1 max-w-sm ${isLight ? 'text-slate-600' : 'text-slate-500'}`}>
            Cuando se tome un pedido o se agreguen nuevos ítems a una mesa y se presione <b>"Enviar Comanda a Barra"</b>, aparecerán aquí discriminados.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {kdsOrders
            .filter(order => {
              if (stationFilter === 'all') return true;
              return order.items.some(i => i.kitchenStatus !== 'entregado' && itemMatchesStation(i));
            })
            .map(order => {
            const elapsed = getElapsedTimeSeconds(order.sentToKitchenAt);
            const isLate = elapsed > 180;
            const isWarning = elapsed > 120 && !isLate;

            const timerColor = isLate
              ? 'bg-rose-500 text-white animate-pulse'
              : isWarning
              ? 'bg-amber-500 text-slate-950 font-black'
              : 'bg-emerald-600 text-white';

            // Discriminación: Ítems pendientes (filtrados por estación) vs Ítems ya entregados previamente
            const pendingItems = order.items.filter(
              i => i.kitchenStatus !== 'entregado' && itemMatchesStation(i)
            );
            const deliveredItems = order.items.filter(i => i.kitchenStatus === 'entregado');
            const anyPulpSelected = pendingItems.some(
              i =>
                i.selectedSourceType === 'pulpa_rescate' ||
                Object.values(i.selectedFruitSources || {}).some(v => v === 'pulpa_rescate')
            );

            return (
              <div
                key={order.tableId}
                className={'rounded-3xl border flex flex-col justify-between overflow-hidden shadow-xl transition-all ' +
                  (isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800') +
                  (isLate ? ' ring-2 ring-rose-500' : '')}
              >
                {/* Cabecera */}
                <div className={'p-3.5 border-b flex items-center justify-between gap-2 ' + (isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800')}>
                  <div className="flex items-center gap-2 min-w-0">
                    <ColorFigure
                      figureId="blenderTimer"
                      progress={Math.min(1, elapsed / 180)}
                      time={elapsed}
                      brandHex={brandHex}
                      hand={themeMode === 'paper'}
                      fitKey="blender"
                      data={{
                        elapsedSec: elapsed,
                        status: isLate ? 'late' : isWarning ? 'warning' : 'ok',
                        itemCount: pendingItems.length,
                        usesPulp: anyPulpSelected
                      } satisfies BlenderTimerData}
                      className="w-16 h-14 shrink-0"
                      ariaLabel={`Licuadora comanda ${order.tableName}`}
                    />
                    <div className="min-w-0">
                      <h3 className="font-black text-base flex items-center gap-1.5 truncate">
                        <span>{order.tableName}</span>
                        {order.customerName && (
                          <span className="text-xs font-semibold text-slate-400 truncate">
                            ({order.customerName})
                          </span>
                        )}
                      </h3>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {order.enableDisposables ? (
                          <span className="text-amber-500 font-bold inline-flex items-center gap-1">
                            <SodaIcon name="bag" size={12} /> Descartables ON
                          </span>
                        ) : (
                          <span className="text-slate-400">🍽️ Vajilla Mesa</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Cronómetro */}
                  <div className={'px-2.5 py-1 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 shadow shrink-0 ' + timerColor}>
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatSeconds(elapsed)}</span>
                  </div>
                </div>

                {/* Contenido con discriminación de ítems */}
                <div className="p-3.5 space-y-3 flex-1 overflow-y-auto max-h-[420px]">
                  
                  {/* SECCIÓN 1: NUEVOS ÍTEMS A PREPARAR (PENDIENTES) */}
                  {pendingItems.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-orange-400 bg-orange-500/10 px-2 py-0.5 rounded-md border border-orange-500/20">
                        <Flame className="w-3 h-3 text-orange-400" />
                        <span>🔔 NUEVOS A PREPARAR ({pendingItems.length})</span>
                      </div>

                      {pendingItems.map((item, idx) => {
                        const hasFruit = (
                          (item.recipeBom && item.recipeBom.some(b => {
                            const ing = ingredients.find(i => i.id === b.ingredientId);
                            return ing?.category === 'frutas' || b.ingredientId.includes('fruta') || b.ingredientId.includes('papaya') || b.ingredientId.includes('fresa') || b.ingredientId.includes('mango') || b.ingredientId.includes('pina');
                          })) ||
                          item.name.toLowerCase().includes('jugo') ||
                          item.name.toLowerCase().includes('papaya') ||
                          item.name.toLowerCase().includes('fresa') ||
                          item.name.toLowerCase().includes('mango') ||
                          item.name.toLowerCase().includes('piña') ||
                          item.name.toLowerCase().includes('surtido')
                        );
                        const isPulp = item.selectedSourceType === 'pulpa_rescate';

                        return (
                          <div key={item.id || idx} className="pl-1 border-l-2 border-orange-500 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <span className={`font-black text-sm flex items-center gap-1.5 ${
                                isLight ? 'text-slate-900' : 'text-white'
                              }`}>
                                <span className="w-5 h-5 rounded-md bg-orange-600 text-white flex items-center justify-center text-xs font-mono font-black shrink-0">
                                  {item.quantity}x
                                </span>
                                <span>{item.name}</span>
                                {item.isCombo && (
                                  <span className={`text-[9px] border px-1.5 py-0.2 rounded font-bold ${
                                    isLight ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                  }`}>
                                    COMBO
                                  </span>
                                )}
                              </span>
                              {canDispatchKds && (
                                <button
                                  type="button"
                                  onClick={() => markSingleKdsItemReady(order.tableId, item.id)}
                                  title="Marcar solo este ítem como despachado"
                                  className={`px-2 py-1 rounded-lg border text-[10px] font-black shrink-0 inline-flex items-center gap-1 transition-all cursor-pointer ${
                                    isLight
                                      ? 'bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border-emerald-300'
                                      : 'bg-emerald-500/15 hover:bg-emerald-600 text-emerald-300 hover:text-white border-emerald-500/30'
                                  }`}
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Listo</span>
                                </button>
                              )}
                            </div>

                            {item.notes && (
                              <div className="pl-6">
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                                  isLight ? 'bg-amber-100 text-amber-950 border-amber-300' : 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                                }`}>
                                  <span>📝</span>
                                  <span>{item.notes}</span>
                                </span>
                              </div>
                            )}

                            {item.isCombo && item.comboItems && (
                              <div className="pl-6 mt-1 space-y-0.5">
                                {item.comboItems.map((ci, i) => (
                                  <div key={i} className={`text-xs font-bold flex items-center gap-1.5 ${
                                    isLight ? 'text-amber-800' : 'text-amber-200'
                                  }`}>
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                    <span>{ci.quantity * item.quantity}x {ci.name}</span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {item.selectedSlots && item.selectedSlots.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1 pl-6">
                                {item.selectedSlots.map((s, sIdx) => (
                                  <span key={sIdx} className={`text-[10px] font-bold px-2 py-0.5 rounded border flex items-center gap-1 ${
                                    isLight ? 'bg-cyan-100 text-cyan-900 border-cyan-300' : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                                  }`}>
                                    <span>✨</span>
                                    <span>{s.slotLabel ? `${s.slotLabel}: ` : ''}{s.ingredientName}</span>
                                  </span>
                                ))}
                              </div>
                            )}

                            {item.selectedServing && (() => {
                              const sMult = getEffectiveBomMultiplier(item.selectedServing);
                              return (
                              <div className="pl-6 mt-0.5">
                                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border inline-flex items-center gap-1 ${
                                  isLight ? 'bg-slate-100 text-slate-700 border-slate-300' : 'bg-slate-800 text-slate-300 border-slate-700'
                                }`}>
                                  <span>{getServingEmoji(item.selectedServing.name, item.selectedServing.visualKind)}</span>
                                  <span>Servir en: {item.selectedServing.name}</span>
                                  {sMult !== 1 && (
                                    <span className="px-1 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-mono font-black">
                                      ×{sMult}
                                    </span>
                                  )}
                                </span>
                              </div>
                              );
                            })()}

                            {item.selectedModifiers.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1 pl-6">
                                {item.selectedModifiers.map(mod => {
                                  const masterTop = mod.toppingMasterId
                                    ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                                    : undefined;
                                  const isExc = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';
                                  return (
                                    <span
                                      key={mod.id}
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                        isExc
                                          ? isLight
                                            ? 'bg-rose-100 text-rose-900 border-rose-300'
                                            : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                          : isLight
                                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                                          : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                      }`}
                                    >
                                      {isExc ? `🚫 ${mod.label}` : `★ ${mod.label}`}
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            {/* RECETA SÚPER SENCILLA POR UNIDAD (ESTILO FRUTIX) */}
                            {showBarRecipe && (() => {
                              const menuProd = allMenuProducts.find(p => p.id === item.productId);
                              const modLabelsLower = (item.selectedModifiers || []).map(m => m.label.toLowerCase());
                              const hasSinAzucar =
                                item.selectedModifiers?.some(m => m.id === 'mod-sin-azucar') ||
                                modLabelsLower.some(l => l.includes('sin azucar') || l.includes('sin azúcar'));
                              const hasSinMayonesa = modLabelsLower.some(l => l.includes('sin mayonesa'));
                              const hasSinMantequilla = modLabelsLower.some(l => l.includes('sin mantequilla'));

                              const excludedIngredientIds = new Set<string>();
                              (item.selectedModifiers || []).forEach(mod => {
                                const masterTop = mod.toppingMasterId
                                  ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                                  : undefined;
                                if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') {
                                  const excludedId = mod.ingredientId || masterTop?.ingredientId;
                                  if (excludedId) excludedIngredientIds.add(excludedId);
                                }
                              });

                              const mapPulpaForBom = (origId: string, origQty: number, origUnit: MeasurementUnit) => {
                                const fruitSel = item.selectedFruitSources?.[origId];
                                const usePulp = fruitSel !== undefined ? fruitSel === 'pulpa_rescate' : isPulp;
                                if (!usePulp) return { id: origId, qty: origQty, unit: origUnit, isRescuePulp: false };
                                if (origId === 'sub-mix-surtido-fresco' || origId.includes('surtid')) {
                                  return { id: 'ing-pulpa-mixta', qty: 0.15, unit: 'kg' as MeasurementUnit, isRescuePulp: true };
                                }
                                if (origId === 'sub-porcion-mango-fresco' || origId.includes('mango')) {
                                  return { id: 'ing-pulpa-mango', qty: 0.18, unit: 'kg' as MeasurementUnit, isRescuePulp: true };
                                }
                                if (origId === 'sub-porcion-fresa-limpia' || origId.includes('fresa')) {
                                  return { id: 'ing-pulpa-fresa', qty: 0.15, unit: 'kg' as MeasurementUnit, isRescuePulp: true };
                                }
                                if (origId === 'sub-porcion-papaya-limpia' || origId.includes('papaya')) {
                                  return { id: 'ing-pulpa-papaya', qty: 0.15, unit: 'kg' as MeasurementUnit, isRescuePulp: true };
                                }
                                if (origId === 'sub-porcion-pina-limpia' || origId.includes('pina') || origId.includes('piña')) {
                                  return { id: 'ing-pulpa-pina', qty: 0.15, unit: 'kg' as MeasurementUnit, isRescuePulp: true };
                                }
                                return { id: origId, qty: origQty, unit: origUnit, isRescuePulp: false };
                              };

                              const renderRecipeUnitCard = (
                                key: string,
                                unitQty: number,
                                bomList: typeof item.recipeBom,
                                prepNote?: string,
                                titlePrefix?: string,
                                includeItemExtras?: boolean
                              ) => {
                                const edibleChips: Array<{
                                  key: string;
                                  emoji: string;
                                  name: string;
                                  fullName: string;
                                  measure: string;
                                  excluded?: boolean;
                                  isPulp?: boolean;
                                  isExtra?: boolean;
                                }> = [];
                                const disposableNames: string[] = [];

                                (bomList || []).forEach((b, bIdx) => {
                                  const resolved = mapPulpaForBom(b.ingredientId, b.quantity, b.unit);
                                  const ing = ingredients.find(i => i.id === resolved.id) || ingredients.find(i => i.id === b.ingredientId);
                                  const isDisp = b.isDisposable || ing?.itemType === 'descartable';
                                  const fullName = ing?.name || b.ingredientId;
                                  if (isDisp) {
                                    disposableNames.push(`${b.quantity} ${shortBarName(fullName)}`);
                                    return;
                                  }

                                  const nameLower = fullName.toLowerCase();
                                  const isExcluded =
                                    excludedIngredientIds.has(resolved.id) ||
                                    excludedIngredientIds.has(b.ingredientId) ||
                                    (hasSinAzucar && (resolved.id.includes('azucar') || nameLower.includes('azucar') || nameLower.includes('azúcar'))) ||
                                    (hasSinMayonesa && (resolved.id.includes('mayonesa') || nameLower.includes('mayonesa'))) ||
                                    (hasSinMantequilla && (resolved.id.includes('mantequilla') || nameLower.includes('mantequilla')));

                                  edibleChips.push({
                                    key: `${key}-bom-${bIdx}`,
                                    emoji: resolved.isRescuePulp ? '❄️' : getBarEmoji(resolved.id, fullName, ing?.icon),
                                    name: resolved.isRescuePulp ? `Pulpa ${shortBarName(fullName)}` : shortBarName(fullName),
                                    fullName,
                                    measure: formatBarMeasure(
                                      resolved.qty * (item.isCombo ? 1 : getEffectiveBomMultiplier(item.selectedServing)),
                                      resolved.unit
                                    ),
                                    excluded: isExcluded,
                                    isPulp: resolved.isRescuePulp
                                  });
                                });

                                if (includeItemExtras) {
                                  const slotMult = getEffectiveBomMultiplier(item.selectedServing);
                                  (item.selectedSlots || []).forEach((slot, sIdx) => {
                                    const ing = ingredients.find(i => i.id === slot.ingredientId);
                                    edibleChips.push({
                                      key: `${key}-slot-${sIdx}`,
                                      emoji: getBarEmoji(slot.ingredientId, slot.ingredientName, ing?.icon),
                                      name: shortBarName(slot.ingredientName),
                                      fullName: `${slot.slotLabel}: ${slot.ingredientName}`,
                                      measure: formatBarMeasure(slot.quantity * slotMult, slot.unit),
                                      isExtra: true
                                    });
                                  });

                                  (item.selectedModifiers || []).forEach((mod, mIdx) => {
                                    const masterTop = mod.toppingMasterId
                                      ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                                      : undefined;
                                    if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') return;
                                    const targetIngId = mod.selectedVariantIngredientId || mod.ingredientId;
                                    if (!targetIngId || !mod.quantity || !mod.unit) return;
                                    const ing = ingredients.find(i => i.id === targetIngId);
                                    const rawLabel = ing?.name || mod.selectedVariantName || mod.label;
                                    edibleChips.push({
                                      key: `${key}-mod-${mIdx}`,
                                      emoji: getBarEmoji(targetIngId, rawLabel, ing?.icon),
                                      name: `+ ${shortBarName(rawLabel)}`,
                                      fullName: mod.label,
                                      measure: formatBarMeasure(mod.quantity, mod.unit),
                                      isExtra: true
                                    });
                                  });
                                }

                                if (edibleChips.length === 0 && !prepNote && disposableNames.length === 0) {
                                  return null;
                                }

                                return (
                                  <div
                                    key={key}
                                    className={`ml-5 mt-1.5 rounded-2xl border p-2.5 space-y-1.5 ${
                                      isLight
                                        ? 'bg-amber-50/75 border-amber-300/80 text-slate-900'
                                        : 'bg-slate-950/75 border-slate-700/80 text-slate-100'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <span className={`text-[10px] font-black uppercase tracking-wider ${
                                        isLight ? 'text-amber-900' : 'text-amber-300'
                                      }`}>
                                        {titlePrefix ? `${titlePrefix} · ` : ''}
                                        {unitQty > 1 ? 'Receta x unidad' : 'Receta (1 und)'}
                                      </span>
                                      {unitQty > 1 && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-black bg-orange-600 text-white shadow-sm">
                                          ×{unitQty} iguales
                                        </span>
                                      )}
                                    </div>

                                    {edibleChips.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {edibleChips.map(chip => (
                                          <span
                                            key={chip.key}
                                            title={chip.fullName}
                                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold border ${
                                              chip.excluded
                                                ? isLight
                                                  ? 'bg-rose-100 text-rose-800 border-rose-300 line-through'
                                                  : 'bg-rose-500/20 text-rose-300 border-rose-500/40 line-through'
                                                : chip.isPulp
                                                ? isLight
                                                  ? 'bg-purple-100 text-purple-900 border-purple-300'
                                                  : 'bg-purple-500/20 text-purple-200 border-purple-500/40'
                                                : chip.isExtra
                                                ? isLight
                                                  ? 'bg-cyan-100 text-cyan-950 border-cyan-300'
                                                  : 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                                                : isLight
                                                ? 'bg-white text-slate-900 border-slate-300 shadow-sm'
                                                : 'bg-slate-900 text-slate-100 border-slate-700'
                                            }`}
                                          >
                                            <span>{chip.excluded ? '🚫' : chip.emoji}</span>
                                            <span>{chip.excluded ? `SIN ${chip.name}` : chip.name}</span>
                                            {!chip.excluded && (
                                              <span className={`font-mono text-[10px] px-1 py-0.2 rounded ${
                                                isLight ? 'bg-slate-100 text-slate-800' : 'bg-slate-800 text-amber-300'
                                              }`}>
                                                {chip.measure}
                                              </span>
                                            )}
                                          </span>
                                        ))}
                                      </div>
                                    )}

                                    {prepNote && (
                                      <div className={`text-[11px] font-bold flex items-start gap-1 pt-0.5 ${
                                        isLight ? 'text-amber-950' : 'text-amber-200'
                                      }`}>
                                        <span>⚡</span>
                                        <span>{prepNote}</span>
                                      </div>
                                    )}

                                    {order.enableDisposables && disposableNames.length > 0 && (
                                      <div className={`text-[10px] font-semibold flex items-start gap-1.5 pt-1 border-t ${
                                        isLight ? 'text-slate-700 border-amber-200/80' : 'text-slate-400 border-slate-800'
                                      }`}>
                                        <span className="shrink-0 whitespace-nowrap font-bold">📦 Empaque (x1):</span>
                                        <span className="leading-snug">{disposableNames.join(', ')}</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              };

                              if (item.isCombo && item.comboItems && item.comboItems.length > 0) {
                                return (
                                  <div className="space-y-1">
                                    {item.comboItems.map((ci, cIdx) => {
                                      const subProd = allMenuProducts.find(p => p.id === ci.productId);
                                      if (!subProd) return null;
                                      return renderRecipeUnitCard(
                                        `${item.id}-combo-${cIdx}`,
                                        ci.quantity * item.quantity,
                                        subProd.recipeBom,
                                        subProd.prepNote,
                                        ci.name,
                                        false
                                      );
                                    })}
                                  </div>
                                );
                              }

                              return renderRecipeUnitCard(
                                `${item.id}-single`,
                                item.quantity,
                                item.recipeBom,
                                menuProd?.prepNote,
                                undefined,
                                true
                              );
                            })()}

                            {/* DECISIÓN OPERATIVA BARRA: ¿Fruta Fresca o Pulpa de Rescate (Pastilla Compacta por Fruta)? */}
                            {hasFruit && (() => {
                              const fruitPairs = getFruitPulpPairs(item);
                              if (fruitPairs.length === 0) return null;

                              return (
                                <div className="pl-6 pt-1.5 space-y-1">
                                  {fruitPairs.map(p => {
                                    const isPulpForThisFruit = p.currentSource === 'pulpa_rescate';
                                    return (
                                      <div
                                        key={p.fruitId}
                                        className={`flex items-center justify-between gap-2 max-w-[280px] rounded-lg px-2 py-0.5 border ${
                                          isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-900/60 border-slate-800/80'
                                        }`}
                                      >
                                        <span className={`text-[11px] font-bold flex items-center gap-1 truncate ${
                                          isLight ? 'text-slate-800' : 'text-slate-300'
                                        }`}>
                                          <span>{p.fruitEmoji}</span>
                                          <span>{p.fruitName}</span>
                                        </span>
                                        <div className={`inline-flex items-center p-0.5 rounded-md border shrink-0 ${
                                          isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700/60'
                                        }`}>
                                          <button
                                            type="button"
                                            disabled={!canDispatchKds}
                                            onClick={() => canDispatchKds && updateItemSourceType(order.tableId, item.id, 'fruta_fresca', p.fruitId)}
                                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all flex items-center gap-1 disabled:opacity-60 disabled:cursor-default ${
                                              !isPulpForThisFruit
                                                ? 'bg-emerald-600 text-white shadow-sm'
                                                : isLight ? 'text-slate-600 hover:text-slate-900' : 'text-slate-400 hover:text-slate-200'
                                            }`}
                                            title={`Preparado con pack porcionado fresco (${p.fruitName}). Stock disponible: ${p.freshStock}`}
                                          >
                                            <SodaIcon name="fruit-fresh" size={13} />
                                            <span>Fresco</span>
                                            <span className="text-[9px] font-mono opacity-80 font-normal">
                                              {p.freshNum}{p.freshStock.includes('und') ? 'u' : 'k'}
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            disabled={!canDispatchKds}
                                            onClick={() => canDispatchKds && updateItemSourceType(order.tableId, item.id, 'pulpa_rescate', p.fruitId)}
                                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all flex items-center gap-1 disabled:opacity-60 disabled:cursor-default ${
                                              isPulpForThisFruit
                                                ? 'bg-purple-600 text-white shadow-sm'
                                                : isLight ? 'text-slate-600 hover:text-purple-700' : 'text-slate-400 hover:text-purple-300'
                                            }`}
                                            title={`Preparado con pulpa congelada (${p.pulpName}). Stock disponible: ${p.pulpStock}`}
                                          >
                                            <SodaIcon name="pulp-frozen" size={13} />
                                            <span>Pulpa</span>
                                            <span className="text-[9px] font-mono opacity-80 font-normal">
                                              {p.pulpNum}{p.pulpStock.includes('und') ? 'u' : 'k'}
                                            </span>
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-center text-xs text-emerald-400 font-bold">
                      ✓ Todos los ítems actuales ya fueron despachados
                    </div>
                  )}

                  {/* SECCIÓN 2: ÍTEMS YA ENTREGADOS PREVIAMENTE (DISCRIMINADOS) */}
                  {deliveredItems.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-800">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        <span>Ya servidos en mesa ({deliveredItems.length}):</span>
                      </div>
                      <div className="space-y-1 pl-1 opacity-60">
                        {deliveredItems.map((item, idx) => (
                          <div key={item.id || idx} className="text-xs text-slate-400 flex items-center justify-between line-through">
                            <span>{item.quantity}x {item.name}</span>
                            <span className="text-[10px] text-emerald-500 font-sans font-bold">✓ Servido</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Botón de Despacho */}
                <div className={`p-3 border-t ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/40 border-slate-800'
                }`}>
                  {canDispatchKds ? (
                    <button
                      onClick={() => markKdsItemsReady(order.tableId)}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-extrabold text-xs rounded-2xl shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <Check className="w-4 h-4 stroke-[3]" />
                      <span>MARCAR LISTO / DESPACHADO</span>
                    </button>
                  ) : (
                    <div
                      className={`w-full py-2.5 rounded-2xl border text-center text-[11px] font-bold ${
                        isLight
                          ? 'bg-slate-100 border-slate-200 text-slate-600'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      Solo visualización (Mozo) — Despacho exclusivo de Barra o Caja
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
