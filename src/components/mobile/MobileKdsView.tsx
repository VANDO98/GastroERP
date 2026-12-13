import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Clock,
  Check,
  Flame,
  CheckCircle2,
  Bell,
  BellOff,
  RotateCcw,
  BookOpen
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { MeasurementUnit, OrderItem } from '../../types';
import { ColorFigure } from '../ui/ColorFigure';
import type { BlenderTimerData } from '../../lib/colorfigures/figures';
import { getEffectiveBomMultiplier, getServingEmoji } from '../../lib/servingHelpers';

function playKdsChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0.09, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.2);
    });
  } catch {
    // Ignorar restricciones de reproducción automática en WebView
  }
}

function formatBarMeasure(qty: number, unit: MeasurementUnit): string {
  if (unit === 'kg') {
    return qty < 1 ? `${Math.round(qty * 1000)}g` : `${Number(qty.toFixed(2))}kg`;
  }
  if (unit === 'L') {
    return qty < 1 ? `${Math.round(qty * 1000)}ml` : `${Number(qty.toFixed(2))}L`;
  }
  return `${Number(qty.toFixed(2))} und`;
}

const SHORT_NAME_RULES: Array<[string[], string]> = [
  [['papaya'], 'Papaya'],
  [['fresa'], 'Fresas'],
  [['piña', 'pina'], 'Piña'],
  [['plátano', 'platano'], 'Plátano'],
  [['mango'], 'Mango'],
  [['maracuyá', 'maracuya'], 'Maracuyá'],
  [['lúcuma', 'lucuma'], 'Lúcuma'],
  [['azúcar', 'azucar'], 'Azúcar'],
  [['leche deslact'], 'Leche Deslact.'],
  [['leche fresca', 'leche entera'], 'Leche Entera'],
  [['leche evaporada'], 'Leche Evap.'],
  [['huevo'], 'Huevos'],
  [['mantequilla'], 'Mantequilla'],
  [['fudge'], 'Fudge'],
  [['chantilly'], 'Chantilly'],
  [['waffle'], 'Mix Waffles'],
  [['queso edam'], 'Queso Edam'],
  [['jamón', 'jamon'], 'Jamón'],
  [['pollo'], 'Pollo'],
  [['mayonesa'], 'Mayonesa'],
  [['algarrobina'], 'Algarrobina'],
  [['cedron', 'cedrón'], 'Cedrón'],
  [['hielo'], 'Hielo']
];

function shortBarName(fullName: string): string {
  const lower = fullName.toLowerCase();
  for (const [keywords, label] of SHORT_NAME_RULES) {
    if (keywords.some(k => lower.includes(k))) return label;
  }
  return fullName.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).join(' ');
}

const EMOJI_RULES: Array<[string[], string]> = [
  [['papaya'], '🍈'],
  [['fresa'], '🍓'],
  [['piña', 'pina'], '🍍'],
  [['plátano', 'platano'], '🍌'],
  [['mango'], '🥭'],
  [['maracuy'], '💛'],
  [['lucuma', 'lúcuma'], '🟠'],
  [['azucar', 'azúcar'], '🍚'],
  [['leche'], '🥛'],
  [['fudge', 'chocolate', 'moka'], '🍫'],
  [['huevo'], '🥚'],
  [['mantequilla'], '🧈'],
  [['queso'], '🧀'],
  [['jamon', 'jamón', 'pollo'], '🍗'],
  [['mayonesa'], '🥫'],
  [['waffle'], '🧇'],
  [['helado'], '🍨'],
  [['pan'], '🥖'],
  [['hielo'], '🧊']
];

function getBarEmoji(ingId: string, ingName: string, customIcon?: string): string {
  if (customIcon) return customIcon;
  const s = `${ingId} ${ingName}`.toLowerCase();
  for (const [keywords, emoji] of EMOJI_RULES) {
    if (keywords.some(k => s.includes(k))) return emoji;
  }
  return '🥄';
}

const PULP_SOURCE_MAP: Array<{ keys: string[]; id: string; qty: number }> = [
  { keys: ['surtid', 'mix'], id: 'ing-pulpa-mixta', qty: 0.15 },
  { keys: ['mango'], id: 'ing-pulpa-mango', qty: 0.18 },
  { keys: ['fresa'], id: 'ing-pulpa-fresa', qty: 0.15 },
  { keys: ['papaya'], id: 'ing-pulpa-papaya', qty: 0.15 },
  { keys: ['pina', 'piña'], id: 'ing-pulpa-pina', qty: 0.15 }
];

/**
 * Vista KDS optimizada 100% para pantalla vertical de Android.
 */
export const MobileKdsView: React.FC = () => {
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

  const isLight = themeMode !== 'dark';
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

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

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
    if (totalPendingItemsCount > prevPendingRef.current) {
      if (soundEnabled) playKdsChime();
      window.GastroAndroidBridge?.vibrate?.(180);
    }
    prevPendingRef.current = totalPendingItemsCount;
  }, [totalPendingItemsCount, soundEnabled]);

  const toggleSound = () => {
    setSoundEnabled(prev => {
      const next = !prev;
      try {
        localStorage.setItem('gastro_kds_sound', String(next));
      } catch {
        // Ignorar errores de almacenamiento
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
        // Ignorar errores de almacenamiento
      }
      return next;
    });
  };

  const productStationMap = useMemo(() => {
    const map = new Map<string, 'fria' | 'caliente'>();
    menuConfig.lines.forEach(line => {
      const lid = `${line.id} ${line.name}`.toLowerCase();
      const station: 'fria' | 'caliente' =
        lid.includes('caliente') ||
        lid.includes('cocina') ||
        lid.includes('plancha') ||
        lid.includes('sandwich') ||
        lid.includes('waffle')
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

  const allMenuProducts = useMemo(
    () => menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products)),
    [menuConfig]
  );

  const itemMatchesStation = (item: OrderItem): boolean => {
    if (stationFilter === 'all') return true;
    if (item.isCombo && item.comboItems) {
      return item.comboItems.some(ci => (productStationMap.get(ci.productId) || 'fria') === stationFilter);
    }
    return (productStationMap.get(item.productId) || 'fria') === stationFilter;
  };

  const getElapsedTimeSeconds = (sentAt?: string): number => {
    if (!sentAt) return 0;
    return Math.max(0, Math.floor((currentTime - new Date(sentAt).getTime()) / 1000));
  };

  const formatSeconds = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const getFruitPulpPairs = (item: OrderItem) => {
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
              ['fruta', 'surtid', 'mango', 'fresa', 'papaya', 'pina'].some(k => ing.id.includes(k))) ||
            (ing.unit === 'kg' &&
              ing.itemType === 'insumo' &&
              ['fruta', 'mango', 'fresa', 'papaya', 'piña', 'pina', 'maracuyá', 'plátano'].some(k =>
                ing.name.toLowerCase().includes(k)
              )))
        ) {
          if (!fruitIngs.some(f => f.id === ing.id)) fruitIngs.push(ing);
        }
      });
    }

    const pairs: Array<{
      fruitId: string;
      fruitName: string;
      fruitEmoji: string;
      freshNum: number;
      freshUnit: string;
      pulpNum: number;
      pulpUnit: string;
      currentSource: 'fruta_fresca' | 'pulpa_rescate';
    }> = [];

    const fruitKeywords = ['surtid', 'mix', 'papaya', 'fresa', 'mango', 'piña', 'pina', 'maracuyá', 'maracuya', 'guanábana', 'lucuma', 'lúcuma'];
    fruitIngs.forEach(freshIng => {
      const lower = freshIng.name.toLowerCase();
      const idLower = freshIng.id.toLowerCase();
      const matchedKey = fruitKeywords.find(k => lower.includes(k) || idLower.includes(k));
      const pulpIng = matchedKey
        ? ingredients.find(
            i =>
              i.id !== freshIng.id &&
              (i.category === 'pulpas_congeladas' ||
                (i.itemType === 'subreceta' && i.name.toLowerCase().includes('pulpa')) ||
                i.id.startsWith('ing-pulpa-')) &&
              (i.name.toLowerCase().includes(matchedKey) || i.id.toLowerCase().includes(matchedKey))
          )
        : undefined;
      if (!pulpIng) return;

      pairs.push({
        fruitId: freshIng.id,
        fruitName: shortBarName(freshIng.name),
        fruitEmoji: getBarEmoji(freshIng.id, freshIng.name, freshIng.icon),
        freshNum: freshIng.stock,
        freshUnit: freshIng.unit,
        pulpNum: pulpIng.stock,
        pulpUnit: pulpIng.unit,
        currentSource: item.selectedFruitSources?.[freshIng.id] || item.selectedSourceType || 'fruta_fresca'
      });
    });

    return pairs;
  };

  const filteredOrders = kdsOrders.filter(order => {
    if (stationFilter === 'all') return true;
    return order.items.some(i => i.kitchenStatus !== 'entregado' && itemMatchesStation(i));
  });

  return (
    <div className={`flex-1 flex flex-col overflow-hidden min-h-0 ${isLight ? 'bg-slate-100' : 'bg-slate-950'}`}>
      {/* Cabecera compacta móvil KDS */}
      <div
        className={`px-3 py-2.5 border-b space-y-2.5 shrink-0 ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2.5 py-1 rounded-full bg-orange-600 text-white text-xs font-mono font-black shrink-0">
              {filteredOrders.length} activas
            </span>
            {!canDispatchKds && (
              <span className="text-xs font-bold text-sky-600 dark:text-sky-300 truncate">
                Solo lectura (Mozo)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canDispatchKds && kdsRecallCount > 0 && (
              <button
                type="button"
                onClick={recallLastKdsDispatch}
                className={`h-10 px-3 rounded-xl border text-xs font-black inline-flex items-center gap-1 active:scale-95 ${
                  isLight
                    ? 'bg-purple-50 text-purple-800 border-purple-300'
                    : 'bg-purple-500/20 text-purple-200 border-purple-500/40'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>({kdsRecallCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleSound}
              aria-label="Activar o silenciar timbre KDS"
              className={`h-10 px-3 rounded-xl border text-xs font-black inline-flex items-center gap-1.5 active:scale-95 ${
                soundEnabled
                  ? isLight
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : isLight
                  ? 'bg-slate-100 text-slate-500 border-slate-300'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {soundEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
              <span>{soundEnabled ? 'Timbre' : 'Mudo'}</span>
            </button>

            <button
              type="button"
              onClick={toggleBarRecipe}
              className={`h-10 px-3 rounded-xl border text-xs font-black inline-flex items-center gap-1.5 active:scale-95 ${
                showBarRecipe
                  ? isLight
                    ? 'bg-amber-100 text-amber-900 border-amber-400'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : isLight
                  ? 'bg-slate-100 text-slate-600 border-slate-300'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Receta</span>
            </button>
          </div>
        </div>

        {/* Selector segmentado de estación */}
        <div
          className={`grid grid-cols-3 p-1 rounded-xl border gap-1 ${
            isLight ? 'bg-slate-100 border-slate-200' : 'bg-slate-950 border-slate-800'
          }`}
        >
          {[
            { id: 'all' as const, label: 'Todas' },
            { id: 'fria' as const, label: '🥤 Fría' },
            { id: 'caliente' as const, label: '🔥 Caliente' }
          ].map(st => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStationFilter(st.id)}
              className={`py-2 rounded-lg text-xs font-black transition-all ${
                stationFilter === st.id
                  ? 'bg-orange-600 text-white shadow-sm'
                  : isLight
                  ? 'text-slate-600'
                  : 'text-slate-400'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lista de comandas a ancho completo */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
        {filteredOrders.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center">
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
            <p className="text-lg font-black">Barra libre de comandas</p>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              Las nuevas comandas enviadas desde el POS aparecerán aquí al instante.
            </p>
          </div>
        ) : (
          filteredOrders.map(order => {
            const elapsed = getElapsedTimeSeconds(order.sentToKitchenAt);
            const isCritical = elapsed >= 300;
            const isWarning = elapsed >= 180 && !isCritical;
            const pendingItems = order.items.filter(
              i => i.kitchenStatus !== 'entregado' && itemMatchesStation(i)
            );
            const deliveredItems = order.items.filter(i => i.kitchenStatus === 'entregado');
            const anyPulpSelected = pendingItems.some(
              i =>
                i.selectedSourceType === 'pulpa_rescate' ||
                Object.values(i.selectedFruitSources || {}).some(v => v === 'pulpa_rescate')
            );

            const barColor = isCritical
              ? 'bg-rose-600'
              : isWarning
              ? 'bg-amber-500'
              : 'bg-emerald-600';

            return (
              <article
                key={order.tableId}
                className={`rounded-2xl border overflow-hidden shadow-md ${
                  isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
                } ${isCritical ? 'ring-2 ring-rose-500' : ''}`}
              >
                {/* Franja superior semafórica de urgencia */}
                <div className={`h-1.5 w-full ${barColor}`} />

                {/* Cabecera de comanda */}
                <div
                  className={`px-3.5 py-3 border-b flex items-center justify-between gap-2 ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                  }`}
                >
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
                        status: isCritical ? 'late' : isWarning ? 'warning' : 'ok',
                        itemCount: pendingItems.length,
                        usesPulp: anyPulpSelected
                      } satisfies BlenderTimerData}
                      className="w-16 h-14 shrink-0"
                      ariaLabel={`Licuadora comanda ${order.tableName}`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-lg font-black truncate">{order.tableName}</h3>
                        {order.customerName && (
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                            ({order.customerName})
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold mt-0.5 text-slate-500 dark:text-slate-400">
                        {order.enableDisposables ? '🛍️ Para llevar / Descartables' : '🍽️ Servicio en salón'}
                      </p>
                    </div>
                  </div>

                  <div
                    className={`px-3 py-1.5 rounded-xl text-sm font-mono font-black flex items-center gap-1.5 shrink-0 ${barColor} text-white`}
                  >
                    <Clock className="w-4 h-4" />
                    <span>{formatSeconds(elapsed)}</span>
                  </div>
                </div>

                {/* Ítems pendientes */}
                <div className="p-3.5 space-y-3">
                  {pendingItems.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-orange-600 dark:text-orange-400">
                        <Flame className="w-4 h-4" />
                        <span>Por preparar ({pendingItems.length})</span>
                      </div>

                      {pendingItems.map((item, idx) => {
                        const fruitPairs = getFruitPulpPairs(item);
                        const menuProd = allMenuProducts.find(p => p.id === item.productId);
                        const isPulp = item.selectedSourceType === 'pulpa_rescate';

                        const excludedIds = new Set<string>();
                        (item.selectedModifiers || []).forEach(mod => {
                          const masterTop = mod.toppingMasterId
                            ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                            : undefined;
                          if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') {
                            const eid = mod.ingredientId || masterTop?.ingredientId;
                            if (eid) excludedIds.add(eid);
                          }
                        });

                        const servingMult = getEffectiveBomMultiplier(item.selectedServing);

                        const recipeLines = (() => {
                          if (!showBarRecipe) return [];
                          const boms = item.isCombo && item.comboItems
                            ? item.comboItems.flatMap(ci => {
                                const sub = allMenuProducts.find(p => p.id === ci.productId);
                                return sub ? sub.recipeBom : [];
                              })
                            : item.recipeBom || [];

                          const bomLines = boms
                            .map(b => {
                              const fruitSel = item.selectedFruitSources?.[b.ingredientId];
                              const usePulp = fruitSel !== undefined ? fruitSel === 'pulpa_rescate' : isPulp;
                              let targetId = b.ingredientId;
                              let targetQty = b.quantity;
                              let targetUnit = b.unit;
                              if (usePulp) {
                                const mapped = PULP_SOURCE_MAP.find(m =>
                                  m.keys.some(k => b.ingredientId.includes(k))
                                );
                                if (mapped) {
                                  targetId = mapped.id;
                                  targetQty = mapped.qty;
                                  targetUnit = 'kg';
                                }
                              }
                              const ing =
                                ingredients.find(i => i.id === targetId) ||
                                ingredients.find(i => i.id === b.ingredientId);
                              if (b.isDisposable || ing?.itemType === 'descartable') return null;
                              const fullName = ing?.name || b.ingredientId;
                              const excluded =
                                excludedIds.has(targetId) || excludedIds.has(b.ingredientId);
                              return {
                                id: `${b.ingredientId}-${targetId}`,
                                name: usePulp ? `Pulpa ${shortBarName(fullName)}` : shortBarName(fullName),
                                measure: formatBarMeasure(
                                  targetQty * (item.isCombo ? 1 : servingMult),
                                  targetUnit
                                ),
                                excluded
                              };
                            })
                            .filter(Boolean) as Array<{ id: string; name: string; measure: string; excluded: boolean }>;

                          const slotLines = !item.isCombo
                            ? (item.selectedSlots || []).map((slot, sIdx) => ({
                                id: `slot-${sIdx}-${slot.ingredientId}`,
                                name: shortBarName(slot.ingredientName),
                                measure: formatBarMeasure(slot.quantity * servingMult, slot.unit),
                                excluded: false
                              }))
                            : [];

                          return [...bomLines, ...slotLines];
                        })();

                        return (
                          <div
                            key={item.id || idx}
                            className={`pl-3 border-l-4 border-orange-500 space-y-2 pb-2 ${
                              idx < pendingItems.length - 1 ? 'border-b border-slate-200 dark:border-slate-800' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0">
                                <span className="w-7 h-7 rounded-lg bg-orange-600 text-white font-mono font-black text-sm flex items-center justify-center shrink-0">
                                  {item.quantity}x
                                </span>
                                <div className="min-w-0">
                                  <p className="text-base font-black leading-snug">{item.name}</p>
                                  {item.selectedServing && (
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 flex-wrap">
                                      <span>{getServingEmoji(item.selectedServing.name, item.selectedServing.visualKind)}</span>
                                      <span>{item.selectedServing.name}</span>
                                      {servingMult !== 1 && (
                                        <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-mono font-black">
                                          ×{servingMult}
                                        </span>
                                      )}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {canDispatchKds && (
                                <button
                                  type="button"
                                  onClick={() => markSingleKdsItemReady(order.tableId, item.id)}
                                  className={`h-10 px-3 rounded-xl border text-xs font-black inline-flex items-center gap-1 shrink-0 active:scale-95 ${
                                    isLight
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                  }`}
                                >
                                  <Check className="w-4 h-4" />
                                  <span>Listo</span>
                                </button>
                              )}
                            </div>

                            {item.isCombo && item.comboItems && (
                              <div className="space-y-0.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                                {item.comboItems.map((ci, cIdx) => (
                                  <div key={cIdx}>
                                    • {ci.quantity * item.quantity}x {ci.name}
                                  </div>
                                ))}
                              </div>
                            )}

                            {item.selectedSlots && item.selectedSlots.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {item.selectedSlots.map((s, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                      isLight
                                        ? 'bg-cyan-50 text-cyan-900 border-cyan-300'
                                        : 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                                    }`}
                                  >
                                    ✨ {s.slotLabel ? `${s.slotLabel}: ` : ''}{s.ingredientName}
                                  </span>
                                ))}
                              </div>
                            )}

                            {item.selectedModifiers.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {item.selectedModifiers.map(mod => {
                                  const masterTop = mod.toppingMasterId
                                    ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                                    : undefined;
                                  const isExc = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';
                                  return (
                                    <span
                                      key={mod.id}
                                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                        isExc
                                          ? isLight
                                            ? 'bg-rose-100 text-rose-900 border-rose-300'
                                            : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                          : isLight
                                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                                          : 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                                      }`}
                                    >
                                      {isExc ? `🚫 ${mod.label}` : `★ ${mod.label}`}
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            {item.notes && (
                              <div
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-black border inline-block ${
                                  isLight
                                    ? 'bg-amber-100 text-amber-950 border-amber-300'
                                    : 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                                }`}
                              >
                                📝 {item.notes}
                              </div>
                            )}

                            {showBarRecipe && (recipeLines.length > 0 || menuProd?.prepNote) && (
                              <div
                                className={`p-2.5 rounded-xl border space-y-1.5 ${
                                  isLight
                                    ? 'bg-amber-50/70 border-amber-200'
                                    : 'bg-slate-950/70 border-slate-800'
                                }`}
                              >
                                <div className="flex flex-wrap gap-1.5">
                                  {recipeLines.map((rl, rIdx) => (
                                    <span
                                      key={`${rl.id}-${rIdx}`}
                                      className={`px-2 py-1 rounded-lg text-xs font-bold border ${
                                        rl.excluded
                                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-400 line-through'
                                          : isLight
                                          ? 'bg-white text-slate-900 border-slate-300'
                                          : 'bg-slate-900 text-slate-100 border-slate-700'
                                      }`}
                                    >
                                      {rl.excluded ? `SIN ${rl.name}` : `${rl.name} (${rl.measure})`}
                                    </span>
                                  ))}
                                </div>
                                {menuProd?.prepNote && (
                                  <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                                    ⚡ {menuProd.prepNote}
                                  </p>
                                )}
                              </div>
                            )}

                            {fruitPairs.length > 0 && (
                              <div className="space-y-1.5 pt-1">
                                {fruitPairs.map(pair => {
                                  const isPulpFruit = pair.currentSource === 'pulpa_rescate';
                                  return (
                                    <div
                                      key={pair.fruitId}
                                      className={`flex items-center justify-between gap-2 p-2 rounded-xl border ${
                                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'
                                      }`}
                                    >
                                      <span className="text-xs font-black flex items-center gap-1.5 truncate">
                                        <span>{pair.fruitEmoji}</span>
                                        <span>{pair.fruitName}</span>
                                      </span>
                                      <div className="grid grid-cols-2 gap-1 shrink-0">
                                        <button
                                          type="button"
                                          disabled={!canDispatchKds}
                                          onClick={() =>
                                            canDispatchKds &&
                                            updateItemSourceType(order.tableId, item.id, 'fruta_fresca', pair.fruitId)
                                          }
                                          className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-all ${
                                            !isPulpFruit
                                              ? 'bg-emerald-600 text-white'
                                              : isLight
                                              ? 'bg-white border border-slate-300 text-slate-600'
                                              : 'bg-slate-900 border border-slate-700 text-slate-400'
                                          }`}
                                        >
                                          Fresco ({pair.freshNum}
                                          {pair.freshUnit === 'und' ? 'u' : 'k'})
                                        </button>
                                        <button
                                          type="button"
                                          disabled={!canDispatchKds}
                                          onClick={() =>
                                            canDispatchKds &&
                                            updateItemSourceType(order.tableId, item.id, 'pulpa_rescate', pair.fruitId)
                                          }
                                          className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-all ${
                                            isPulpFruit
                                              ? 'bg-purple-600 text-white'
                                              : isLight
                                              ? 'bg-white border border-slate-300 text-slate-600'
                                              : 'bg-slate-900 border border-slate-700 text-slate-400'
                                          }`}
                                        >
                                          Pulpa ({pair.pulpNum}
                                          {pair.pulpUnit === 'und' ? 'u' : 'k'})
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center text-sm font-bold text-emerald-600 dark:text-emerald-400">
                      ✓ Ítems de esta estación ya despachados
                    </div>
                  )}

                  {deliveredItems.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 opacity-70">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Ya servidos ({deliveredItems.length})</span>
                      </div>
                      {deliveredItems.map((di, dIdx) => (
                        <div key={di.id || dIdx} className="text-xs text-slate-500 line-through flex justify-between">
                          <span>
                            {di.quantity}x {di.name}
                          </span>
                          <span className="text-emerald-600 font-bold">✓ Servido</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Botón de despacho completo */}
                <div
                  className={`p-3 border-t ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/50 border-slate-800'
                  }`}
                >
                  {canDispatchKds ? (
                    <button
                      type="button"
                      onClick={() => markKdsItemsReady(order.tableId)}
                      className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white font-black text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition-all"
                    >
                      <Check className="w-5 h-5 stroke-[3]" />
                      <span>DESPACHAR COMANDA</span>
                    </button>
                  ) : (
                    <div
                      className={`w-full py-3 rounded-xl border text-center text-xs font-bold ${
                        isLight
                          ? 'bg-slate-100 border-slate-200 text-slate-600'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      Solo visualización (Mozo)
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};
