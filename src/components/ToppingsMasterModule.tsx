import React, { useState, useMemo } from 'react';
import {
  Sparkles,
  Plus,
  Search,
  Trash2,
  Edit3,
  AlertCircle
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ToppingMaster, MeasurementUnit } from '../types';

export const ToppingsMasterModule: React.FC = () => {
  const {
    toppingsMaster,
    addToppingMaster,
    updateToppingMaster,
    deleteToppingMaster,
    ingredients,
    ingredientCategories,
    themeMode
  } = useApp();

  const isLight = themeMode !== 'dark';

  // Solo categorías marcadas como variables (isSlotCategory === true)
  const slotCategories = useMemo(
    () => ingredientCategories.filter(c => c.isSlotCategory),
    [ingredientCategories]
  );

  // Insumos aptos para toppings ordenados alfabéticamente A-Z (excluye estrictamente descartables y productos de limpieza)
  const sortedIngredients = useMemo(() => {
    return ingredients
      .filter(i => {
        if (i.itemType === 'descartable') return false;
        const cat = (i.category || '').toLowerCase();
        if (cat === 'limpieza' || cat.includes('limpieza')) return false;
        const nm = i.name.toLowerCase();
        if (
          nm.includes('lejía') || nm.includes('lejia') || nm.includes('cloro') ||
          nm.includes('detergente') || nm.includes('lavavajilla') || nm.includes('desinfectante') ||
          nm.includes('bolsa') || nm.includes('vaso') || nm.includes('taper') || nm.includes('táper') ||
          nm.includes('servilleta') || nm.includes('cubierto') || nm.includes('sorbete') || nm.includes('cañita')
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) =>
        a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
      );
  }, [ingredients]);

  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterType, setFilterType] = useState<'all' | 'insumo' | 'subreceta' | 'exclude'>('all');

  // Modales
  const [showModal, setShowModal] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionType, setActionType] = useState<'add' | 'exclude'>('add');
  const [name, setName] = useState<string>('');
  const [ingredientId, setIngredientId] = useState<string>(sortedIngredients[0]?.id || '');
  const [portionQuantity, setPortionQuantity] = useState<string>('0.010');
  const [portionUnit, setPortionUnit] = useState<MeasurementUnit>('kg');
  const [defaultPriceDelta, setDefaultPriceDelta] = useState<string>('1.50');
  const [isActive, setIsActive] = useState<boolean>(true);
  const [hasVariants, setHasVariants] = useState<boolean>(false);
  const [variantCategory, setVariantCategory] = useState<string>('helados');
  const [ingSearchInput, setIngSearchInput] = useState<string>('');
  const [showIngSuggestions, setShowIngSuggestions] = useState<boolean>(false);

  // Insumos filtrados por sugerencia de búsqueda
  const filteredIngSuggestions = useMemo(() => {
    if (!ingSearchInput.trim()) return sortedIngredients.slice(0, 10);
    const term = ingSearchInput.toLowerCase();
    return sortedIngredients
      .filter(i => i.name.toLowerCase().includes(term) || (i.code && i.code.toLowerCase().includes(term)))
      .slice(0, 10);
  }, [sortedIngredients, ingSearchInput]);

  // Detección automática del tipo de origen según el insumo seleccionado
  const selectedIng = useMemo(() => {
    return ingredients.find(i => i.id === ingredientId) || sortedIngredients[0];
  }, [ingredients, ingredientId, sortedIngredients]);

  const detectedOriginType: 'insumo' | 'subreceta' =
    selectedIng?.itemType === 'subreceta' ? 'subreceta' : 'insumo';

  const handleOpenAdd = () => {
    setEditingId(null);
    setActionType('add');
    setName('');
    const firstIng = sortedIngredients[0];
    if (firstIng) {
      setIngredientId(firstIng.id);
      setPortionUnit(firstIng.unit);
      setIngSearchInput(firstIng.name);
    } else {
      setIngSearchInput('');
    }
    setPortionQuantity('0.010');
    setDefaultPriceDelta('1.50');
    setIsActive(true);
    setHasVariants(false);
    setVariantCategory(slotCategories[0]?.id || '');
    setShowIngSuggestions(false);
    setShowModal(true);
  };

  const handleOpenEdit = (top: ToppingMaster) => {
    setEditingId(top.id);
    setActionType(top.actionType === 'exclude' ? 'exclude' : 'add');
    setName(top.name);
    setIngredientId(top.ingredientId);
    setPortionQuantity(top.portionQuantity.toString());
    setPortionUnit(top.portionUnit);
    setDefaultPriceDelta(top.defaultPriceDelta.toString());
    setIsActive(top.isActive !== false);
    setHasVariants(top.actionType === 'exclude' ? false : (top.hasVariants || false));
    const preferredCat =
      top.variantCategory && slotCategories.some(c => c.id === top.variantCategory)
        ? top.variantCategory
        : slotCategories[0]?.id || '';
    setVariantCategory(preferredCat);
    const linked = ingredients.find(i => i.id === top.ingredientId);
    setIngSearchInput(linked ? linked.name : '');
    setShowIngSuggestions(false);
    setShowModal(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      alert('Por favor ingrese un nombre para el topping o exclusión.');
      return;
    }

    const isExcludeMode = actionType === 'exclude';
    const qty = isExcludeMode ? 0 : (parseFloat(portionQuantity) || 0.010);
    const priceDelta = parseFloat(defaultPriceDelta) || 0;
    const effectiveHasVariants = isExcludeMode ? false : hasVariants;

    let finalIngredientId = ingredientId;
    let originType: 'insumo' | 'subreceta' = detectedOriginType;

    if (effectiveHasVariants) {
      if (!variantCategory || !slotCategories.some(c => c.id === variantCategory)) {
        alert('Selecciona una categoría habilitada como variable (puedes activarla en Insumos & Catálogo).');
        return;
      }
      // Para toppings dinámicos con sabores a elegir en POS, seleccionamos un insumo de referencia de la categoría
      const refIng = ingredients.find(i => (i.category || '').toLowerCase() === variantCategory.toLowerCase()) || sortedIngredients[0];
      if (refIng) {
        finalIngredientId = refIng.id;
        originType = refIng.itemType === 'subreceta' ? 'subreceta' : 'insumo';
      }
    } else {
      if (!finalIngredientId) {
        alert('Error: Debes vincular un insumo o subreceta de almacén para controlar el Kárdex.');
        return;
      }
      const linkedExists = ingredients.some(i => i.id === finalIngredientId);
      if (!linkedExists) {
        alert('Error: El insumo seleccionado no existe en el inventario de almacén.');
        return;
      }
    }

    if (editingId) {
      const existing = toppingsMaster.find(t => t.id === editingId);
      if (existing) {
        updateToppingMaster({
          ...existing,
          name: name.trim(),
          actionType,
          linkedItemType: originType,
          ingredientId: finalIngredientId,
          portionQuantity: qty,
          portionUnit,
          defaultPriceDelta: priceDelta,
          isActive,
          hasVariants: effectiveHasVariants,
          variantCategory: effectiveHasVariants ? variantCategory : undefined,
          allowedIngredientIds: undefined
        });
      }
    } else {
      addToppingMaster({
        name: name.trim(),
        actionType,
        linkedItemType: originType,
        ingredientId: finalIngredientId,
        portionQuantity: qty,
        portionUnit,
        defaultPriceDelta: priceDelta,
        isActive,
        hasVariants: effectiveHasVariants,
        variantCategory: effectiveHasVariants ? variantCategory : undefined,
        allowedIngredientIds: undefined
      });
    }

    setShowModal(false);
  };

  const handleDelete = (id: string, topName: string) => {
    if (window.confirm(`¿Estás seguro de eliminar el topping "${topName}" del catálogo maestro?`)) {
      deleteToppingMaster(id);
    }
  };

  // Filtrado
  const filteredToppings = toppingsMaster.filter(t => {
    const matchesSearch = t.name.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesType =
      filterType === 'all'
        ? true
        : filterType === 'exclude'
        ? t.actionType === 'exclude'
        : t.actionType !== 'exclude' && t.linkedItemType === filterType;
    return matchesSearch && matchesType;
  });

  return (
    <div className={`flex-1 overflow-y-auto h-full min-h-0 p-4 sm:p-6 flex flex-col space-y-5 ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'}`}>
      {/* Header */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
        <div>
          <span className={`text-[10px] font-mono uppercase tracking-wider font-bold ${isLight ? 'text-amber-600' : 'text-amber-400'}`}>
            Módulo de Recetas & Control de Inventario
          </span>
          <h2 className="text-xl font-black flex items-center gap-2 mt-0.5">
            <Sparkles className={`w-5 h-5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
            <span>Catálogo Maestro de Toppings (Con Descuento de Stock)</span>
          </h2>
        </div>

        <button
          onClick={handleOpenAdd}
          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 active:scale-95 transition-all"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>CREAR NUEVO TOPPING</span>
        </button>
      </div>

      {/* Banner Explicativo */}
      <div className={`p-4 rounded-3xl border text-xs flex items-start gap-3 ${
        isLight ? 'bg-amber-50/70 border-amber-200 text-amber-950' : 'bg-amber-500/10 border-amber-500/20 text-amber-200'
      }`}>
        <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h4 className="font-bold text-xs uppercase tracking-tight">Control Riguroso de Porciones y Mermas</h4>
          <p className="text-[11px] leading-relaxed opacity-90">
            A diferencia de las personalizaciones base (*Sin Azúcar*, *Al Tiempo*), cada <strong>Topping</strong> debe existir previamente en este catálogo maestro enlazado a un insumo o subreceta del inventario con su porción exacta (ej. <em>Mango en cubitos $\to$ 10g de Mango</em>). Al venderse en el POS, el ERP descuenta automáticamente el stock real y computa el costo en el Kárdex.
          </p>
        </div>
      </div>

      {/* Buscador y Filtros */}
      <div className={`p-3.5 rounded-3xl border flex flex-wrap items-center justify-between gap-3 ${
        isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900 border-slate-800'
      }`}>
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 ml-1" />
          <input
            type="text"
            placeholder="Buscar topping por nombre..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className={`w-full py-1.5 px-2 rounded-xl text-xs font-semibold focus:outline-none ${
              isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-white'
            }`}
          />
        </div>

        <select
          value={filterType}
          onChange={e => setFilterType(e.target.value as any)}
          className={`py-1.5 px-3 rounded-xl text-xs font-semibold border focus:outline-none ${
            isLight ? 'bg-slate-100 border-slate-300 text-slate-800' : 'bg-slate-950 border-slate-700 text-white'
          }`}
        >
          <option value="all">Todos los Tipos</option>
          <option value="insumo">Insumos Frescos / Abarrotes</option>
          <option value="subreceta">Subrecetas / Pulpas de Rescate</option>
          <option value="exclude">Exclusiones (SIN insumo)</option>
        </select>
      </div>

      {/* Tabla del Catálogo Maestro */}
      <div className={`rounded-3xl border shadow-sm flex flex-col ${
        isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
      }`}>
        <div className="overflow-auto max-h-[62vh] rounded-3xl">
          <table className="w-full text-left border-collapse text-xs relative">
            <thead className="sticky top-0 z-10 shadow-sm">
              <tr className={`border-b text-[10px] font-black uppercase tracking-wider backdrop-blur-md ${
                isLight ? 'bg-slate-100/95 border-slate-200 text-slate-700' : 'bg-slate-950/95 border-slate-800 text-slate-300'
              }`}>
                <th className="py-3 px-4">Nombre del Topping</th>
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4">Insumo / Subreceta de Almacén</th>
                <th className="py-3 px-3 text-center">Porción por Pedido</th>
                <th className="py-3 px-3 text-right">Recargo al Cliente</th>
                <th className="py-3 px-3 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800'}`}>
              {filteredToppings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No se encontraron toppings registrados en el catálogo maestro.
                  </td>
                </tr>
              ) : (
                filteredToppings.map(top => {
                  const ing = ingredients.find(i => i.id === top.ingredientId);
                  const portionCost = ing ? (ing.costPerUnit * top.portionQuantity) : 0;
                  const catObj = ingredientCategories.find(
                    c => c.id === top.variantCategory || c.name.toLowerCase() === (top.variantCategory || '').toLowerCase()
                  );

                  return (
                    <tr
                      key={top.id}
                      className={`transition-colors ${
                        isLight ? 'hover:bg-slate-50' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2">
                          <span className={top.actionType === 'exclude' ? 'text-rose-500' : 'text-amber-500'}>
                            {top.actionType === 'exclude' ? '🚫' : '✨'}
                          </span>
                          <span>{top.name}</span>
                          {top.hasVariants && top.actionType !== 'exclude' && (
                            <span className="text-[9px] bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 px-1.5 py-0.2 rounded font-bold">
                              ✨ Con Variantes
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {top.actionType === 'exclude' ? (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30">
                            🚫 Exclusión (SIN)
                          </span>
                        ) : top.hasVariants ? (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30">
                            ✨ Selección en POS
                          </span>
                        ) : (
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            top.linkedItemType === 'subreceta'
                              ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          }`}>
                            {top.linkedItemType === 'subreceta' ? '🥣 Subreceta / Pulpa' : '📦 Insumo Fresco'}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {top.hasVariants ? (
                          <div>
                            <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                              <span>✨ Selección en POS</span>
                              <span className="text-[9px] bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 px-1 rounded">
                                Dinámico
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-400">
                              Categoría: <strong className={isLight ? 'text-slate-900' : 'text-white'}>{catObj ? `${catObj.icon || '📦'} ${catObj.label || catObj.name}` : top.variantCategory || 'Sabores/Variantes'}</strong>
                            </span>
                          </div>
                        ) : (
                          <>
                            <div className="font-bold text-slate-800 dark:text-slate-200">
                              {ing?.name || top.ingredientId}
                            </div>
                            <span className="text-[10px] font-mono text-slate-400">
                              Cód: {ing?.code || 'N/A'} • Stock: {ing?.stock.toFixed(2)} {ing?.unit}
                            </span>
                          </>
                        )}
                      </td>

                      <td className="py-3 px-3 text-center font-mono font-bold text-amber-600 dark:text-amber-400">
                        {top.actionType === 'exclude' ? (
                          <span className="text-rose-600 dark:text-rose-400 font-black text-[11px]">
                            Anula 100% BOM
                          </span>
                        ) : (
                          <>
                            {top.portionQuantity} {top.portionUnit}
                            <span className="block text-[10px] text-slate-400 font-normal">
                              {top.hasVariants ? 'Porción por sabor' : `Costo: S/ ${portionCost.toFixed(2)}`}
                            </span>
                          </>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">
                        {top.defaultPriceDelta > 0 ? `+ S/ ${top.defaultPriceDelta.toFixed(2)}` : 'Sin recargo'}
                      </td>

                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => updateToppingMaster({ ...top, isActive: top.isActive === false ? true : false })}
                          title="Alternar estado Activo / Inactivo"
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-all active:scale-95 cursor-pointer ${
                            top.isActive !== false
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25'
                              : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700 hover:text-slate-200'
                          }`}
                        >
                          <span>{top.isActive !== false ? '● Activo' : '○ Inactivo'}</span>
                        </button>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenEdit(top)}
                            title="Editar topping"
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-amber-400 transition-all"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(top.id, top.name)}
                            title="Eliminar topping"
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-rose-400 transition-all"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ================= MODAL CREAR / EDITAR TOPPING ================= */}
      {showModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className={`border rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 max-h-[92vh] overflow-y-auto ${
            isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
          }`}>
            <div className={`flex items-center justify-between pb-3 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
              <h3 className="font-black text-base flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-500" />
                <span>{editingId ? 'Editar Regla de Topping' : 'Nuevo Topping o Exclusión'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${
                  isLight ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              {/* Selector de Tipo de Acción */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActionType('add');
                    if (defaultPriceDelta === '0.00' || defaultPriceDelta === '0') setDefaultPriceDelta('1.50');
                  }}
                  className={`p-2.5 rounded-xl border text-xs font-black transition-all cursor-pointer ${
                    actionType === 'add'
                      ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                      : isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  ➕ Adicional / Extra
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionType('exclude');
                    setHasVariants(false);
                    setDefaultPriceDelta('0.00');
                    if ((!name.trim() || name.trim().startsWith('Sin ')) && selectedIng) {
                      setName(`Sin ${selectedIng.name}`);
                    }
                  }}
                  className={`p-2.5 rounded-xl border text-xs font-black transition-all cursor-pointer ${
                    actionType === 'exclude'
                      ? 'bg-rose-600 text-white border-rose-500 shadow'
                      : isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  🚫 Exclusión (SIN)
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {actionType === 'exclude' ? 'Nombre de la Exclusión (ej. Sin Azúcar, Sin Mayonesa)' : 'Nombre Comercial del Topping'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={actionType === 'exclude' ? 'Ej: Sin Azúcar o Sin Mayonesa' : 'Ej: Mango en Cubitos (10g) o + Bola de Helado'}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className={`w-full border rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500 ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>

              {/* Selector de Modo: Fijo vs Variantes (solo aplica para Adicionales) */}
              {actionType !== 'exclude' && (
                <div className={`flex items-center justify-between p-3 rounded-xl border ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'
                }`}>
                  <div>
                    <span className="text-xs font-bold block">¿Requiere elegir sabor o variante en POS?</span>
                    <span className="text-[10px] text-slate-500">
                      {hasVariants ? 'El cajero elegirá un sabor/opción en tiempo real.' : 'Descuenta siempre un insumo fijo específico.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !hasVariants;
                      setHasVariants(next);
                      if (next && (!variantCategory || !slotCategories.some(c => c.id === variantCategory))) {
                        setVariantCategory(slotCategories[0]?.id || '');
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl font-bold text-xs border transition-all ${
                      hasVariants
                        ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/40 ring-1 ring-cyan-500/30'
                        : isLight
                        ? 'bg-white text-slate-700 border-slate-300'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {hasVariants ? '✓ Con Variantes' : '— Insumo Fijo'}
                  </button>
                </div>
              )}

              {hasVariants && actionType !== 'exclude' ? (
                /* MODO VARIANTES: Seleccionar la categoría habilitada como variable (isSlotCategory === true) */
                <div className="p-3 bg-cyan-950/20 border border-cyan-500/30 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5">
                      <span>✨</span>
                      <span>Categoría Variable para Elegir en POS</span>
                    </label>
                    <span className="text-[10px] text-cyan-600 dark:text-cyan-400 font-mono font-bold">
                      {slotCategories.length} habilitadas
                    </span>
                  </div>
                  {slotCategories.length === 0 ? (
                    <div className={`p-2.5 rounded-xl border text-[11px] font-semibold ${
                      isLight ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-amber-950/30 border-amber-500/30 text-amber-200'
                    }`}>
                      No hay categorías habilitadas como variables. Actívalas con el toggle <b>"Categoría Variable (Slot)"</b> en <i>Insumos & Catálogo</i>.
                    </div>
                  ) : (
                    <select
                      value={variantCategory}
                      onChange={e => {
                        const newCat = e.target.value;
                        setVariantCategory(newCat);
                        const sample = ingredients.find(i => (i.category || '').toLowerCase() === newCat.toLowerCase());
                        if (sample) setPortionUnit(sample.unit);
                      }}
                      className={`w-full border border-cyan-500/50 rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-cyan-400 ${
                        isLight ? 'bg-white text-slate-900' : 'bg-slate-950 text-white'
                      }`}
                    >
                      {slotCategories.map(cat => (
                        <option key={cat.id} value={cat.id}>
                          {cat.icon || '📦'} {cat.label || cat.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <p className="text-[10px] text-slate-500 leading-tight">
                    Solo se listan las categorías habilitadas como variables (ej. Sabores de Helado, Tipos de Pan, Frutas). El insumo que elija el cliente será el que se descuente del inventario.
                  </p>
                </div>
              ) : (
                /* MODO INSUMO FIJO O EXCLUSIÓN: Búsqueda predictiva */
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className={`text-xs font-bold ${
                      actionType === 'exclude' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-300'
                    }`}>
                      {actionType === 'exclude'
                        ? 'Insumo a EXCLUIR del inventario (Anula 100% en BOM)'
                        : 'Insumo o Subreceta a Descontar (Búsqueda predictiva)'}
                    </label>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                      detectedOriginType === 'subreceta'
                        ? 'bg-purple-500/20 text-purple-600 dark:text-purple-300 border-purple-500/40'
                        : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                    }`}>
                      {detectedOriginType === 'subreceta' ? '🥣 Subreceta / Base' : '🌱 Insumo de Almacén'}
                    </span>
                  </div>

                  <div className="relative">
                    <div className={`flex items-center border rounded-xl px-2.5 py-1.5 focus-within:border-amber-500 ${
                      isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'
                    }`}>
                      <Search className="w-3.5 h-3.5 text-slate-400 mr-2 shrink-0" />
                      <input
                        type="text"
                        placeholder="Escribe para buscar insumo o pulpa..."
                        value={ingSearchInput}
                        onChange={e => {
                          setIngSearchInput(e.target.value);
                          setShowIngSuggestions(true);
                        }}
                        onFocus={() => setShowIngSuggestions(true)}
                        className={`w-full bg-transparent text-xs font-semibold focus:outline-none ${
                          isLight ? 'text-slate-900' : 'text-white'
                        }`}
                      />
                      {ingredientId && (
                        <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 shrink-0">
                          Seleccionado
                        </span>
                      )}
                    </div>

                    {showIngSuggestions && filteredIngSuggestions.length > 0 && (
                      <div className={`absolute left-0 right-0 top-full mt-1 border rounded-xl shadow-2xl z-20 max-h-48 overflow-y-auto divide-y ${
                        isLight ? 'bg-white border-slate-300 divide-slate-200' : 'bg-slate-950 border-slate-700 divide-slate-800'
                      }`}>
                        {filteredIngSuggestions.map(ing => (
                          <button
                            key={ing.id}
                            type="button"
                            onClick={() => {
                              setIngredientId(ing.id);
                              setIngSearchInput(ing.name);
                              setPortionUnit(ing.unit);
                              if (actionType === 'exclude' && (!name.trim() || name.trim().startsWith('Sin '))) {
                                setName(`Sin ${ing.name}`);
                              }
                              setShowIngSuggestions(false);
                            }}
                            className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between transition-colors ${
                              ingredientId === ing.id
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : isLight
                                ? 'text-slate-800 hover:bg-slate-100'
                                : 'text-slate-200 hover:bg-slate-800/80'
                            }`}
                          >
                            <div>
                              <span className="font-bold">{ing.name}</span>
                              <span className="text-[10px] text-slate-500 ml-2">
                                ({ing.itemType === 'subreceta' ? '🥣 Subreceta' : '🌱 Insumo'})
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-500">
                              Stock: {ing.stock.toFixed(2)} {ing.unit} • S/ {ing.costPerUnit.toFixed(2)}/{ing.unit}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {selectedIng && (
                    <p className="text-[10px] text-slate-500 mt-1">
                      Seleccionado: <strong>{selectedIng.name}</strong> • Stock actual: <strong className="text-amber-600 dark:text-amber-400">{selectedIng.stock.toFixed(2)} {selectedIng.unit}</strong>
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">Recargo en Carta (S/)</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={defaultPriceDelta}
                  onChange={e => setDefaultPriceDelta(e.target.value)}
                  className={`w-full border font-mono rounded-xl p-2.5 text-xs font-bold focus:outline-none ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>

              {actionType === 'exclude' ? (
                <div className={`p-3 rounded-xl border text-[11px] font-semibold ${
                  isLight ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                }`}>
                  🚫 Al activar esta opción en el POS, el ERP tachará el insumo en la pantalla KDS y <strong>no lo descontará del inventario FIFO ni lo sumará al Food Cost</strong>.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Porción a Descontar</label>
                    <input
                      type="number"
                      step="any"
                      required
                      placeholder="Ej. 0.010 para 10g"
                      value={portionQuantity}
                      onChange={e => setPortionQuantity(e.target.value)}
                      className={`w-full border font-mono rounded-xl p-2.5 text-xs font-bold focus:outline-none ${
                        isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">Unidad</label>
                    <select
                      value={portionUnit}
                      onChange={e => setPortionUnit(e.target.value as any)}
                      className={`w-full border rounded-xl p-2.5 text-xs font-semibold focus:outline-none ${
                        isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                      }`}
                    >
                      <option value="kg">Kilos (kg)</option>
                      <option value="L">Litros (L)</option>
                      <option value="und">Unidades (und)</option>
                    </select>
                  </div>
                </div>
              )}

              <div className={`flex items-center justify-between p-3 rounded-xl border ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'
              }`}>
                <div>
                  <span className="text-xs font-bold block">Estado en Catálogo</span>
                  <span className="text-[10px] text-slate-500">Si está inactivo, no aparecerá en el POS</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsActive(!isActive)}
                  className={`px-3 py-1.5 rounded-xl font-bold text-xs border transition-all ${
                    isActive
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                      : isLight
                      ? 'bg-white text-slate-600 border-slate-300'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  {isActive ? '● Activo' : '○ Inactivo'}
                </button>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className={`flex-1 py-3 font-bold rounded-xl text-xs ${
                    isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/20 active:scale-95"
                >
                  {editingId ? 'ACTUALIZAR REGLA' : 'GUARDAR EN CATÁLOGO'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
