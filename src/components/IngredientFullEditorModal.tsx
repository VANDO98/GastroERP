import React, { useMemo, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Check,
  Sparkles,
  Package,
  Clock,
  Hourglass
} from 'lucide-react';
import type {
  DetailedPurchaseInvoice,
  Ingredient,
  IngredientCategory,
  IngredientPresentation,
  ItemType,
  MeasurementUnit,
  PurchaseRecord,
  Supplier
} from '../types';
import {
  findCategoryForIngredient,
  unitToRestauranLabel
} from '../lib/ingredientHelpers';

interface IngredientFullEditorModalProps {
  ingredient: Ingredient;
  categories: IngredientCategory[];
  suppliers: Supplier[];
  detailedInvoices: DetailedPurchaseInvoice[];
  purchases: PurchaseRecord[];
  isLight: boolean;
  onClose: () => void;
  onSave: (updated: Ingredient) => void;
}

export const IngredientFullEditorModal: React.FC<IngredientFullEditorModalProps> = ({
  ingredient,
  categories,
  suppliers,
  detailedInvoices,
  purchases,
  isLight,
  onClose,
  onSave
}) => {
  const [code, setCode] = useState(ingredient.code || '');
  const [internalCode, setInternalCode] = useState(ingredient.internalCode || '');
  const [sameInternalCode, setSameInternalCode] = useState(
    Boolean(ingredient.internalCode && ingredient.internalCode === ingredient.code)
  );
  const [name, setName] = useState(ingredient.name || '');
  const [itemType, setItemType] = useState<ItemType>(ingredient.itemType || 'insumo');
  const [unit, setUnit] = useState<MeasurementUnit>(ingredient.unit || 'kg');
  const [categoryId, setCategoryId] = useState(ingredient.category || '');
  const [icon, setIcon] = useState(ingredient.icon || '');
  const [defaultSupplierId, setDefaultSupplierId] = useState(ingredient.defaultSupplierId || '');
  const [purchaseWastePercent, setPurchaseWastePercent] = useState(
    ingredient.purchaseWastePercent !== undefined ? String(ingredient.purchaseWastePercent) : ''
  );
  const [abcClass, setAbcClass] = useState<'' | 'A' | 'B' | 'C'>(ingredient.abcClass || '');
  const [isTaxAffected, setIsTaxAffected] = useState(Boolean(ingredient.isTaxAffected));

  // Inventario y parámetros manuales (vacío = hereda de categoría)
  const [stock, setStock] = useState(String(ingredient.stock ?? 0));
  const [minStock, setMinStock] = useState(String(ingredient.minStock ?? 0));
  const [maxStock, setMaxStock] = useState(
    ingredient.maxStock !== undefined && ingredient.maxStock !== null ? String(ingredient.maxStock) : ''
  );
  const [costPerUnit, setCostPerUnit] = useState(String(ingredient.costPerUnit ?? 0));
  const [leadTimeDays, setLeadTimeDays] = useState(
    ingredient.leadTimeDays !== undefined && ingredient.leadTimeDays !== null ? String(ingredient.leadTimeDays) : ''
  );
  const [shelfLifeDays, setShelfLifeDays] = useState(
    ingredient.shelfLifeDays !== undefined && ingredient.shelfLifeDays !== null ? String(ingredient.shelfLifeDays) : ''
  );

  const [presentations, setPresentations] = useState<IngredientPresentation[]>(() => {
    if (ingredient.presentations && ingredient.presentations.length > 0) {
      return ingredient.presentations;
    }
    return [
      {
        id: `pres-${Date.now()}`,
        name: unitToRestauranLabel(ingredient.unit),
        quantity: 1,
        unit: ingredient.unit,
        cost: Number(ingredient.costPerUnit || 0),
        minCost: 0,
        maxCost: 0,
        isControlUnit: true,
        isForSale: false,
        salePrice: 0,
        isStandard: false,
        isActive: true
      }
    ];
  });

  const selectedCategoryObj = useMemo(
    () =>
      findCategoryForIngredient(
        { ...ingredient, category: categoryId },
        categories
      ),
    [ingredient, categoryId, categories]
  );

  // Calcular costo mínimo y máximo histórico desde compras para autocompletar
  const historicalCostRange = useMemo(() => {
    const values: number[] = [];
    detailedInvoices.forEach(inv => {
      if (inv.status === 'Anulado') return;
      inv.items.forEach(it => {
        if (it.ingredientId === ingredient.id) {
          const uc = it.quantity > 0 ? it.total / it.quantity : it.unitValue;
          if (Number.isFinite(uc) && uc > 0) values.push(uc);
        }
      });
    });
    purchases.forEach(p => {
      if (p.ingredientId === ingredient.id && Number.isFinite(p.costPerUnit) && p.costPerUnit > 0) {
        values.push(p.costPerUnit);
      }
    });
    if (values.length === 0) return null;
    return {
      min: Math.min(...values),
      max: Math.max(...values)
    };
  }, [detailedInvoices, purchases, ingredient.id]);

  const handleAddPresentation = () => {
    setPresentations(prev => [
      ...prev,
      {
        id: `pres-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: '',
        quantity: 1,
        unit,
        cost: Number(costPerUnit || 0),
        minCost: 0,
        maxCost: 0,
        isControlUnit: prev.length === 0,
        isForSale: false,
        salePrice: 0,
        isStandard: false,
        isActive: true
      }
    ]);
  };

  const updatePres = <K extends keyof IngredientPresentation>(
    idx: number,
    key: K,
    value: IngredientPresentation[K]
  ) => {
    setPresentations(prev =>
      prev.map((row, i) => {
        if (key === 'isControlUnit' && value === true) {
          return { ...row, isControlUnit: i === idx };
        }
        return i === idx ? { ...row, [key]: value } : row;
      })
    );
  };

  const removePres = (idx: number) => {
    setPresentations(prev => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length > 0 && !next.some(r => r.isControlUnit)) {
        next[0] = { ...next[0], isControlUnit: true };
      }
      return next;
    });
  };

  const handleAutocompleteMinMax = () => {
    if (!historicalCostRange) return;
    setPresentations(prev =>
      prev.map(row => ({
        ...row,
        minCost: Number((historicalCostRange.min * (row.quantity || 1)).toFixed(2)),
        maxCost: Number((historicalCostRange.max * (row.quantity || 1)).toFixed(2))
      }))
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const parsedLead = leadTimeDays.trim() === '' ? null : Number(leadTimeDays);
    const parsedShelf = shelfLifeDays.trim() === '' ? null : Number(shelfLifeDays);
    const parsedMaxStock = maxStock.trim() === '' ? null : Number(maxStock);
    const parsedWaste = purchaseWastePercent.trim() === '' ? undefined : Number(purchaseWastePercent);

    const updated: Ingredient = {
      ...ingredient,
      code: code.trim(),
      internalCode: sameInternalCode ? code.trim() : internalCode.trim() || undefined,
      name: name.trim(),
      itemType,
      unit,
      category: itemType === 'insumo' ? categoryId || undefined : ingredient.category,
      icon: icon.trim() || undefined,
      defaultSupplierId: defaultSupplierId || undefined,
      purchaseWastePercent: parsedWaste !== undefined && Number.isFinite(parsedWaste) ? parsedWaste : undefined,
      abcClass: abcClass === '' ? undefined : abcClass,
      isTaxAffected,
      stock: Number.isFinite(Number(stock)) ? Number(stock) : ingredient.stock,
      minStock: Number.isFinite(Number(minStock)) ? Number(minStock) : ingredient.minStock,
      maxStock: parsedMaxStock !== null && Number.isFinite(parsedMaxStock) ? parsedMaxStock : null,
      costPerUnit: Number.isFinite(Number(costPerUnit)) ? Number(costPerUnit) : ingredient.costPerUnit,
      leadTimeDays: parsedLead !== null && Number.isFinite(parsedLead) && parsedLead >= 0 ? parsedLead : null,
      shelfLifeDays: parsedShelf !== null && Number.isFinite(parsedShelf) && parsedShelf >= 0 ? parsedShelf : null,
      presentations: presentations.map(p => ({
        ...p,
        name: p.name.trim() || unitToRestauranLabel(p.unit),
        quantity: Number(p.quantity) || 1,
        cost: Number(p.cost) || 0,
        minCost: Number(p.minCost) || 0,
        maxCost: Number(p.maxCost) || 0,
        salePrice: Number(p.salePrice) || 0
      })),
      lastUpdated: new Date().toISOString()
    };

    onSave(updated);
  };

  const inputClass = `w-full border rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-cyan-500 ${
    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
  }`;

  const cardClass = `p-4 rounded-2xl border space-y-3 ${
    isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
  }`;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className={`w-full max-w-5xl max-h-[92vh] rounded-3xl border shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 ${
          isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-slate-100'
        }`}
      >
        {/* Header */}
        <div className={`px-6 py-4 border-b flex items-center justify-between ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'}`}>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-500">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black">Ficha Completa de Insumo: {ingredient.name}</h3>
              <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                Datos maestros, presentaciones de compra y parámetros manuales de reposición y vida útil
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-8 h-8 rounded-full flex items-center justify-center ${
              isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-700' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contenido */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Bloque 1: Datos básicos */}
          <div className={cardClass}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-cyan-600 text-white text-xs font-black flex items-center justify-center">
                1
              </span>
              <h4 className="text-sm font-black">Datos básicos del insumo</h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-bold mb-1">Código *</label>
                <input type="text" value={code} onChange={e => setCode(e.target.value)} className={inputClass} />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold">Código interno</label>
                  <label className="flex items-center gap-1 text-[10px] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sameInternalCode}
                      onChange={e => setSameInternalCode(e.target.checked)}
                    />
                    Mismo código
                  </label>
                </div>
                <input
                  type="text"
                  disabled={sameInternalCode}
                  value={sameInternalCode ? code : internalCode}
                  onChange={e => setInternalCode(e.target.value)}
                  placeholder="Opcional"
                  className={`${inputClass} ${sameInternalCode ? 'opacity-60' : ''}`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Tipo</label>
                <select
                  value={itemType}
                  onChange={e => setItemType(e.target.value as ItemType)}
                  className={inputClass}
                >
                  <option value="insumo">Insumo</option>
                  <option value="subreceta">Subreceta / Base</option>
                  <option value="descartable">Empaque / Descartable</option>
                  <option value="consumible">Consumible / Limpieza</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Unidad de control</label>
                <select
                  value={unit}
                  onChange={e => setUnit(e.target.value as MeasurementUnit)}
                  className={inputClass}
                >
                  <option value="kg">KILOS (kg)</option>
                  <option value="L">LITROS (L)</option>
                  <option value="und">UNIDADES (und)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Categoría</label>
                <select
                  value={categoryId}
                  onChange={e => setCategoryId(e.target.value)}
                  disabled={itemType !== 'insumo'}
                  className={`${inputClass} ${itemType !== 'insumo' ? 'opacity-60' : ''}`}
                >
                  <option value="">Sin categoría</option>
                  {categories.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.icon || '🏷️'} {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Ícono / Emoji</label>
                <input
                  type="text"
                  value={icon}
                  onChange={e => setIcon(e.target.value)}
                  placeholder={selectedCategoryObj?.icon || '🏷️'}
                  className={inputClass}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold mb-1">Proveedor principal</label>
                <select
                  value={defaultSupplierId}
                  onChange={e => setDefaultSupplierId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">-- Automático según última compra --</option>
                  {suppliers.filter(s => s.isActive).map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.ruc ? `(RUC ${s.ruc})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Merma en compra (%)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  placeholder="0.00"
                  value={purchaseWastePercent}
                  onChange={e => setPurchaseWastePercent(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Clasificación ABC</label>
                <select
                  value={abcClass}
                  onChange={e => setAbcClass(e.target.value as '' | 'A' | 'B' | 'C')}
                  className={inputClass}
                >
                  <option value="">Automática (por consumo)</option>
                  <option value="A">Clase A (Crítico)</option>
                  <option value="B">Clase B (Intermedio)</option>
                  <option value="C">Clase C (Bajo impacto)</option>
                </select>
              </div>
            </div>

            <div className="pt-1 flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={isTaxAffected}
                  onChange={e => setIsTaxAffected(e.target.checked)}
                  className="w-4 h-4 rounded text-cyan-600"
                />
                <span>Insumo afecto a IGV (18%) en compras — desmarcar para frutas/insumos inafectos</span>
              </label>
            </div>
          </div>

          {/* Bloque 2: Presentaciones de compra */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-cyan-600 text-white text-xs font-black flex items-center justify-center">
                  2
                </span>
                <div>
                  <h4 className="text-sm font-black">Presentaciones de compra</h4>
                  <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                    Define en qué formatos compras este insumo (ej. KILOS, Saco x 25kg, Caja x 12)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {historicalCostRange && (
                  <button
                    type="button"
                    onClick={handleAutocompleteMinMax}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1 transition-colors ${
                      isLight
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Autocompletar Costo mín/máx de compras</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddPresentation}
                  className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-black flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Añadir presentación</span>
                </button>
              </div>
            </div>

            <div className={`overflow-x-auto rounded-xl border ${isLight ? 'border-slate-200 bg-white' : 'border-slate-800 bg-slate-950'}`}>
              <table className="w-full text-[11px] text-left">
                <thead className={`text-[10px] uppercase font-extrabold border-b ${
                  isLight ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-slate-900 text-slate-300 border-slate-800'
                }`}>
                  <tr>
                    <th className="px-2.5 py-2 min-w-[130px]">Presentación</th>
                    <th className="px-2 py-2 w-20 text-right">Cantidad</th>
                    <th className="px-2 py-2 w-24">U. medida</th>
                    <th className="px-2 py-2 w-24 text-right">Costo</th>
                    <th className="px-2 py-2 w-24 text-right">Costo mín</th>
                    <th className="px-2 py-2 w-24 text-right">Costo máx</th>
                    <th className="px-2 py-2 text-center">U. control</th>
                    <th className="px-2 py-2 text-center">Se vende</th>
                    <th className="px-2 py-2 w-24 text-right">P. venta</th>
                    <th className="px-2 py-2 text-center">Es estándar</th>
                    <th className="px-2 py-2 text-center">Activa</th>
                    <th className="px-2 py-2 text-center">Ajustes</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800/70'}`}>
                  {presentations.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={row.name}
                          placeholder="Ej. KILOS, CAJA"
                          onChange={e => updatePres(idx, 'name', e.target.value)}
                          className={inputClass}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={row.quantity}
                          onChange={e => updatePres(idx, 'quantity', parseFloat(e.target.value) || 0)}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          value={row.unit}
                          onChange={e => updatePres(idx, 'unit', e.target.value as MeasurementUnit)}
                          className={inputClass}
                        >
                          <option value="kg">KILOS</option>
                          <option value="L">LITROS</option>
                          <option value="und">UNIDADES</option>
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={row.cost}
                          onChange={e => updatePres(idx, 'cost', parseFloat(e.target.value) || 0)}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={row.minCost}
                          onChange={e => updatePres(idx, 'minCost', parseFloat(e.target.value) || 0)}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={row.maxCost}
                          onChange={e => updatePres(idx, 'maxCost', parseFloat(e.target.value) || 0)}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.isControlUnit}
                          onChange={e => updatePres(idx, 'isControlUnit', e.target.checked)}
                          className="w-4 h-4 cursor-pointer accent-cyan-600"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.isForSale}
                          onChange={e => updatePres(idx, 'isForSale', e.target.checked)}
                          className="w-4 h-4 cursor-pointer accent-cyan-600"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="any"
                          disabled={!row.isForSale}
                          value={row.salePrice}
                          onChange={e => updatePres(idx, 'salePrice', parseFloat(e.target.value) || 0)}
                          className={`${inputClass} text-right ${!row.isForSale ? 'opacity-45' : ''}`}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.isStandard}
                          onChange={e => updatePres(idx, 'isStandard', e.target.checked)}
                          className="w-4 h-4 cursor-pointer accent-cyan-600"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.isActive}
                          onChange={e => updatePres(idx, 'isActive', e.target.checked)}
                          className="w-4 h-4 cursor-pointer accent-emerald-600"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => removePres(idx)}
                          disabled={presentations.length <= 1}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/15 disabled:opacity-30"
                          title="Eliminar presentación"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bloque 3: Inventario, Lead Time y Vida Útil manuales */}
          <div className={cardClass}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-cyan-600 text-white text-xs font-black flex items-center justify-center">
                3
              </span>
              <div>
                <h4 className="text-sm font-black">Inventario, Reposición y Vida Útil</h4>
                <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                  Si dejas vacío Tiempo de reposición o Vida útil, heredará el valor de su categoría (si tiene).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold mb-1">Stock actual ({unit})</label>
                <input
                  type="number"
                  step="any"
                  value={stock}
                  onChange={e => setStock(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Costo promedio ({`S/ por ${unit}`})</label>
                <input
                  type="number"
                  step="any"
                  value={costPerUnit}
                  onChange={e => setCostPerUnit(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">Stock mínimo ({unit})</label>
                <input
                  type="number"
                  step="any"
                  value={minStock}
                  onChange={e => setMinStock(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold mb-1">
                  Stock máximo (opcional · auto en Reportes con Vida útil)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="Vacío = calcula en Reportes"
                  value={maxStock}
                  onChange={e => setMaxStock(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="text-[11px] font-bold mb-1 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Tiempo de reposición / Lead Time (días)</span>
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder={
                    selectedCategoryObj?.defaultLeadTimeDays !== undefined && selectedCategoryObj?.defaultLeadTimeDays !== null
                      ? `Hereda categoría (${selectedCategoryObj.defaultLeadTimeDays} d)`
                      : 'Ej. 1, 2, 5 (manual)'
                  }
                  value={leadTimeDays}
                  onChange={e => setLeadTimeDays(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="text-[11px] font-bold mb-1 flex items-center gap-1">
                  <Hourglass className="w-3.5 h-3.5 text-amber-500" />
                  <span>Vida útil promedio (días)</span>
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder={
                    selectedCategoryObj?.defaultShelfLifeDays !== undefined && selectedCategoryObj?.defaultShelfLifeDays !== null
                      ? `Hereda categoría (${selectedCategoryObj.defaultShelfLifeDays} d)`
                      : 'Vacío = No perecible'
                  }
                  value={shelfLifeDays}
                  onChange={e => setShelfLifeDays(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className={`px-6 py-3.5 border-t flex items-center justify-end gap-2.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'}`}>
          <button
            type="button"
            onClick={onClose}
            className={`px-5 py-2.5 rounded-xl text-xs font-bold ${
              isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-emerald-600/20"
          >
            <Check className="w-4 h-4" />
            <span>Guardar Ficha Completa</span>
          </button>
        </div>
      </form>
    </div>
  );
};
