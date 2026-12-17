import React, { useEffect, useState, useMemo } from 'react';
import {
  BookOpen,
  Plus,
  Sparkles,
  Search,
  Edit3,
  Filter,
  FileSpreadsheet
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fetchPosFiscalConfigApi } from '../services/apiService';
import type { Product, BomItem, QuickModifier, FlavorSlotConfig, ServingOptionConfig } from '../types';
import { getEffectiveBomMultiplier, getServingEmoji } from '../lib/servingHelpers';
import {
  buildFoodCostCupData,
  calculateBomItemsCost,
  calculateFlavorSlotProjectedCost,
  calculateFlavorSlotsTotalCost,
  generateNextRecipeSku
} from '../lib/ingredientHelpers';
import type { SearchableOption } from './SearchableSelect';
import { ColorFigure } from './ui/ColorFigure';
import { SodaIcon } from './ui/SodaIcons';
import type { FoodCostCupData } from '../lib/colorfigures/figures';
import { RecipeCreateModal } from './recipes/RecipeCreateModal';
import { RecipeEditModal } from './recipes/RecipeEditModal';
import { BulkExcelImportModal } from './BulkExcelImportModal';

export const RecipesModule: React.FC = () => {
  const {
    menuConfig,
    ingredients,
    ingredientCategories,
    addNewProductRecipe,
    updateProductRecipe,
    addRecipeCategory,
    themeMode,
    brandHex,
    toppingsMaster
  } = useApp();
  const isLight = themeMode !== 'dark';
  const [showCupXray, setShowCupXray] = useState<boolean>(true);
  const [showCupLabels, setShowCupLabels] = useState<boolean>(true);

  // Insumos ordenados alfabéticamente A-Z para el BOM
  const sortedIngredients = useMemo(() => {
    return [...ingredients].sort((a, b) =>
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );
  }, [ingredients]);

  // Opciones de insumos para SearchableSelect (con código, unidad y costo)
  const ingredientOptions: SearchableOption[] = useMemo(() => {
    return sortedIngredients.map(ing => ({
      id: ing.id,
      code: ing.code,
      label: ing.name,
      subtitle: `S/ ${ing.costPerUnit.toFixed(2)} / ${ing.unit}`,
      badge: `${ing.unit}`,
      category: ing.category
    }));
  }, [sortedIngredients]);

  // Opciones de toppings maestros para SearchableSelect
  const toppingOptions: SearchableOption[] = useMemo(() => {
    return toppingsMaster.map(tm => {
      const linkedIng = ingredients.find(i => i.id === tm.ingredientId);
      const catObj = ingredientCategories.find(
        c => c.id === tm.variantCategory || c.name.toLowerCase() === (tm.variantCategory || '').toLowerCase()
      );
      const isExclude = tm.actionType === 'exclude';
      const subtitle = isExclude
        ? `🚫 Exclusión • Anula ${linkedIng?.name || tm.ingredientId} del BOM`
        : tm.hasVariants
        ? `✨ Selección en POS (${catObj ? `${catObj.icon || '🏷️'} ${catObj.name}` : tm.variantCategory || 'Variantes'}) • ${tm.portionQuantity} ${tm.portionUnit}`
        : `${tm.portionQuantity} ${tm.portionUnit} de ${linkedIng?.name || tm.ingredientId}`;

      return {
        id: tm.id,
        code: isExclude ? 'SIN' : 'TOP',
        label: tm.name,
        subtitle,
        badge: isExclude
          ? tm.defaultPriceDelta > 0
            ? `SIN (+S/ ${tm.defaultPriceDelta.toFixed(2)})`
            : 'SIN'
          : `+ S/ ${tm.defaultPriceDelta.toFixed(2)}`
      };
    });
  }, [toppingsMaster, ingredients, ingredientCategories]);

  // Todas las recetas activas del catálogo (incluye recetas de carta y subrecetas pre-elaboradas)
  const allProducts = menuConfig.lines.flatMap(l =>
    l.categories.flatMap(c =>
      c.products.map(p => ({
        ...p,
        lineId: l.id,
        categoryId: c.id,
        categoryName: c.name,
        isActive: p.isActive !== false
      }))
    )
  );

  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [selectedProductId, setSelectedProductId] = useState<string>(allProducts[0]?.id || '');

  // Nueva Categoría de Receta
  const [showAddCatModal, setShowAddCatModal] = useState<boolean>(false);
  const [showBulkImportModal, setShowBulkImportModal] = useState<boolean>(false);
  const [newCatName, setNewCatName] = useState<string>('');
  const [newCatLine, setNewCatLine] = useState<string>(menuConfig.lines[0]?.id || '');

  // Modal para Crear Nueva Receta
  const [showNewRecipeModal, setShowNewRecipeModal] = useState<boolean>(false);
  const [newProductName, setNewProductName] = useState<string>('');
  const [newProductShortName, setNewProductShortName] = useState<string>('');
  const [newProductDescription, setNewProductDescription] = useState<string>('');
  const [newProductPrepNote, setNewProductPrepNote] = useState<string>('');
  const [newProductSku, setNewProductSku] = useState<string>('');
  const [newProductLine, setNewProductLine] = useState<string>(menuConfig.lines[0]?.id || '');
  const [newProductCategoryId, setNewProductCategoryId] = useState<string>(
    menuConfig.lines[0]?.categories[0]?.id || ''
  );
  const [newProductPrice, setNewProductPrice] = useState<string>('12.00');
  const [newProductTaxAffectation, setNewProductTaxAffectation] = useState<'10' | '20' | '30'>('10');
  const [newProductType, setNewProductType] = useState<'final' | 'intermedia' | 'base'>('final');
  const [newProductYieldUnit, setNewProductYieldUnit] = useState<'kg' | 'L' | 'und'>('kg');
  const [newBomItems, setNewBomItems] = useState<BomItem[]>([]);
  const [newFlavorSlots, setNewFlavorSlots] = useState<FlavorSlotConfig[]>([]);
  const [newServingOptions, setNewServingOptions] = useState<ServingOptionConfig[]>([]);
  const [newQuickModifiers, setNewQuickModifiers] = useState<QuickModifier[]>([]);
  const [newModBaseLabel, setNewModBaseLabel] = useState<string>('');
  const [newSelectedToppingId, setNewSelectedToppingId] = useState<string>(toppingsMaster[0]?.id || '');
  const [newRecipeActiveTab, setNewRecipeActiveTab] = useState<'bom' | 'options'>('bom');

  // Modal para Editar Receta Existente
  const [showEditModal, setShowEditModal] = useState<boolean>(false);
  const [editProductName, setEditProductName] = useState<string>('');
  const [editProductShortName, setEditProductShortName] = useState<string>('');
  const [editProductPrice, setEditProductPrice] = useState<string>('');
  const [editProductTaxAffectation, setEditProductTaxAffectation] = useState<'10' | '20' | '30'>('10');
  const [editProductDescription, setEditProductDescription] = useState<string>('');
  const [showTaxAffectationConfig, setShowTaxAffectationConfig] = useState<boolean>(false);

  useEffect(() => {
    void fetchPosFiscalConfigApi()
      .then(cfg => setShowTaxAffectationConfig(Boolean(cfg?.featureFlags?.enableFreeAndExempt)))
      .catch(() => undefined);
  }, []);
  const [editProductPrepNote, setEditProductPrepNote] = useState<string>('');
  const [editBomItems, setEditBomItems] = useState<BomItem[]>([]);
  const [editFlavorSlots, setEditFlavorSlots] = useState<FlavorSlotConfig[]>([]);
  const [editServingOptions, setEditServingOptions] = useState<ServingOptionConfig[]>([]);
  const [editQuickModifiers, setEditQuickModifiers] = useState<QuickModifier[]>([]);
  const [newModLabel, setNewModLabel] = useState<string>('');
  const [editTempIngId, setEditTempIngId] = useState<string>(ingredients[0]?.id || '');
  const [editTempQty, setEditTempQty] = useState<string>('0.100');
  const [selectedToppingId, setSelectedToppingId] = useState<string>(toppingsMaster[0]?.id || '');
  const [editRecipeActiveTab, setEditRecipeActiveTab] = useState<'bom' | 'options'>('bom');

  // Selector para añadir insumo a la nueva receta
  const [tempIngId, setTempIngId] = useState<string>(ingredients[0]?.id || '');
  const [tempQty, setTempQty] = useState<string>('0.150');

  // Función para autogenerar correlativo secuencial de SKU
  const generateNextSku = (type: 'final' | 'intermedia' | 'base', line: string) => {
    return generateNextRecipeSku(type, line, menuConfig, allProducts);
  };

  // Toggle de activación / inactivación de receta
  const handleToggleProductActive = (prod: Product) => {
    const updated: Product = {
      ...prod,
      isActive: prod.isActive === false ? true : false
    };
    updateProductRecipe(updated);
  };

  // Insumos descartables disponibles para vincular a presentaciones de servido
  const disposableIngredients = useMemo(() => {
    return ingredients.filter(i =>
      i.itemType === 'descartable' ||
      (i.category || '').toLowerCase().includes('descartable') ||
      i.code?.startsWith('DES-')
    );
  }, [ingredients]);

  // Calcular el costo BOM total de cualquier receta
  const calculateBomCost = (bomItems: BomItem[]) => {
    return calculateBomItemsCost(bomItems, ingredients);
  };

  // Categorías de insumos disponibles para vincular a los slots dinámicos (FILTRADAS POR isSlotCategory === true o todas)
  const availableIngredientCategories = useMemo(() => {
    const slotCats = (ingredientCategories || []).filter(c => c.isSlotCategory);
    const activeCats = slotCats.length > 0
      ? slotCats
      : (ingredientCategories || []);

    return activeCats.map(c => ({
      id: c.id,
      label: `${c.icon || '🏷️'} ${c.label || c.name}`,
      defaultUnit: c.defaultUnit || 'und',
      defaultQty: Number(c.defaultQty) || 1
    }));
  }, [ingredientCategories]);

  // Costo proyectado total de ranuras de sabores variables
  const calculateSlotsCost = (slots: FlavorSlotConfig[] = []) => {
    return calculateFlavorSlotsTotalCost(slots, ingredients);
  };

  // Categorías completas del menú (con iconos y pertenencia a línea)
  const menuCategories = useMemo(() => {
    const list: { id: string; name: string; lineId: string; icon: string }[] = [];
    menuConfig.lines.forEach(l => {
      l.categories.forEach(c => {
        if (c.id === 'cat-subrecetas-base') return;
        list.push({
          id: c.id,
          name: c.name,
          lineId: l.id,
          icon: c.icon || (l.id === 'linea-fria' ? '🥤' : '🥪')
        });
      });
    });
    return list;
  }, [menuConfig]);

  const getRecipeCategoryCount = (catId: string) => {
    if (catId === 'all') return allProducts.length;
    if (catId === 'base') {
      return allProducts.filter(p => p.recipeType === 'base' || p.recipeType === 'intermedia' || p.sku.startsWith('SUB-')).length;
    }
    return allProducts.filter(p => p.categoryId === catId).length;
  };

  // Filtrado de recetas
  const filteredProducts = allProducts.filter(p => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.sku.toLowerCase().includes(searchTerm.toLowerCase());
    const isBase = p.recipeType === 'base' || p.recipeType === 'intermedia' || p.sku.startsWith('SUB-');

    let matchesCategory = true;
    if (filterCategory === 'all') {
      matchesCategory = true;
    } else if (filterCategory === 'base') {
      matchesCategory = isBase;
    } else {
      matchesCategory = p.categoryId === filterCategory;
    }

    return matchesSearch && matchesCategory;
  });

  const selectedProduct = allProducts.find(p => p.id === selectedProductId) || filteredProducts[0] || allProducts[0];

  // Separación técnica: Insumos Comestibles (Salón) vs Descartables Asociados (Llevar)
  const edibleBomItems = useMemo(() => {
    if (!selectedProduct) return [];
    return selectedProduct.recipeBom.filter(b => {
      const ing = ingredients.find(i => i.id === b.ingredientId);
      return !b.isDisposable && ing?.itemType !== 'descartable';
    });
  }, [selectedProduct, ingredients]);

  const disposableBomItems = useMemo(() => {
    if (!selectedProduct) return [];
    return selectedProduct.recipeBom.filter(b => {
      const ing = ingredients.find(i => i.id === b.ingredientId);
      return b.isDisposable || ing?.itemType === 'descartable';
    });
  }, [selectedProduct, ingredients]);

  const slotsCost = calculateSlotsCost(selectedProduct?.flavorSlots || []);
  const edibleCost = calculateBomCost(edibleBomItems) + slotsCost;
  const disposablesCost = calculateBomCost(disposableBomItems);
  const totalBOMCost = edibleCost + disposablesCost;

  // Food Cost Real de Salón (Solo comestibles sobre precio de carta)
  const currentFoodCostPercent =
    selectedProduct && selectedProduct.price > 0
      ? Number(((edibleCost / selectedProduct.price) * 100).toFixed(1))
      : 0;

  // Precio Sugerido Comercial (Meta óptima 30% FC)
  const suggestedMinPrice30 = edibleCost > 0 ? Number((edibleCost / 0.30).toFixed(2)) : 0;
  // Precio Piso de Quiebre (Techo máximo 45% FC)
  const floorPrice45 = edibleCost > 0 ? Number((edibleCost / 0.45).toFixed(2)) : 0;

  // Datos para el vaso didáctico Colorfigures de Food Cost por capas
  const foodCostCupData = useMemo<FoodCostCupData>(
    () =>
      buildFoodCostCupData({
        product: selectedProduct,
        edibleBomItems,
        slotsCost,
        disposablesCost,
        edibleCost,
        currentFoodCostPercent,
        ingredients,
        showCupXray,
        showCupLabels
      }),
    [
      selectedProduct,
      edibleBomItems,
      slotsCost,
      disposablesCost,
      edibleCost,
      currentFoodCostPercent,
      ingredients,
      showCupXray,
      showCupLabels
    ]
  );

  // Iniciar edición de receta existente
  const openEditModal = (prod: Product) => {
    setEditProductName(prod.name);
    setEditProductShortName(prod.shortName || prod.name);
    setEditProductPrice(prod.price.toString());
    setEditProductTaxAffectation(prod.taxAffectation || '10');
    setEditProductDescription(prod.description || '');
    setEditProductPrepNote(prod.prepNote || '');
    setEditBomItems([...prod.recipeBom]);
    setEditFlavorSlots(prod.flavorSlots ? [...prod.flavorSlots] : []);
    setEditServingOptions(prod.servingOptions ? [...prod.servingOptions] : []);
    setEditQuickModifiers(prod.quickModifiers ? [...prod.quickModifiers] : []);
    setSelectedToppingId(toppingsMaster[0]?.id || '');
    setNewModLabel('');
    setEditRecipeActiveTab('bom');
    setShowEditModal(true);
  };

  const handleAddEditBomItem = () => {
    const qty = parseFloat(editTempQty) || 0;
    if (qty <= 0) return;
    const ing = ingredients.find(i => i.id === editTempIngId);
    if (!ing) return;

    setEditBomItems(prev => [
      ...prev,
      {
        ingredientId: ing.id,
        quantity: qty,
        unit: ing.unit,
        isDisposable: ing.itemType === 'descartable'
      }
    ]);
    setEditTempQty('0.100');
  };

  const handleRemoveEditBomItem = (index: number) => {
    setEditBomItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleSaveEditedRecipe = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct || !editProductName.trim() || (editBomItems.length === 0 && editFlavorSlots.length === 0)) return;

    const newEdibleItems = editBomItems.filter(b => {
      const ing = ingredients.find(i => i.id === b.ingredientId);
      return !b.isDisposable && ing?.itemType !== 'descartable';
    });
    const editSlotsCost = calculateSlotsCost(editFlavorSlots);
    const newCost = calculateBomCost(newEdibleItems) + editSlotsCost;
    const updatedProd: Product = {
      ...selectedProduct,
      name: editProductName.trim(),
      shortName: editProductShortName.trim() || editProductName.trim(),
      description: editProductDescription.trim(),
      prepNote: editProductPrepNote.trim() || undefined,
      price: parseFloat(editProductPrice) || selectedProduct.price,
      taxAffectation: selectedProduct.recipeType === 'base' ? undefined : editProductTaxAffectation,
      targetCost: newCost,
      quickModifiers: editQuickModifiers,
      recipeBom: editBomItems,
      flavorSlots: editFlavorSlots.length > 0 ? editFlavorSlots : undefined,
      servingOptions: editServingOptions.length > 0 ? editServingOptions : undefined
    };

    updateProductRecipe(updatedProd);
    setShowEditModal(false);
  };

  // Añadir insumo temporal al constructor de receta
  const handleAddBomItem = () => {
    const qty = parseFloat(tempQty) || 0;
    if (qty <= 0) return;
    const ing = ingredients.find(i => i.id === tempIngId);
    if (!ing) return;

    setNewBomItems(prev => [
      ...prev,
      {
        ingredientId: ing.id,
        quantity: qty,
        unit: ing.unit,
        isDisposable: ing.itemType === 'descartable'
      }
    ]);
    setTempQty('0.100');
  };

  const handleRemoveBomItem = (index: number) => {
    setNewBomItems(prev => prev.filter((_, i) => i !== index));
  };

  const newRecipeEdibleItems = newBomItems.filter(b => {
    const ing = ingredients.find(i => i.id === b.ingredientId);
    return !b.isDisposable && ing?.itemType !== 'descartable';
  });
  const newRecipeSlotsCost = calculateSlotsCost(newFlavorSlots);
  const newRecipeEdibleCost = calculateBomCost(newRecipeEdibleItems) + newRecipeSlotsCost;
  const newRecipeCost = calculateBomCost(newBomItems) + newRecipeSlotsCost;
  const newRecipeSuggestedPrice30 = newRecipeEdibleCost > 0 ? Number((newRecipeEdibleCost / 0.30).toFixed(2)) : 0;
  const newRecipeFloorPrice45 = newRecipeEdibleCost > 0 ? Number((newRecipeEdibleCost / 0.45).toFixed(2)) : 0;

  // Abrir modal de nueva receta preconfigurando SKU secuencial
  const handleOpenNewRecipeModal = () => {
    setNewProductSku(generateNextSku('final', 'linea-fria'));
    setNewProductName('');
    setNewProductShortName('');
    setNewProductDescription('');
    setNewProductPrepNote('');
    setNewProductPrice('12.00');
    setNewProductTaxAffectation('10');
    setNewProductType('final');
    setNewBomItems([]);
    setNewFlavorSlots([]);
    setNewServingOptions([]);
    setNewQuickModifiers([]);
    setNewModBaseLabel('');
    setNewSelectedToppingId(toppingsMaster[0]?.id || '');
    setNewRecipeActiveTab('bom');
    setShowNewRecipeModal(true);
  };

  // Guardar nueva receta y añadirla al menú
  const handleSaveRecipe = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProductName.trim() || (newBomItems.length === 0 && newFlavorSlots.length === 0)) return;

    const isSub = newProductType === 'base' || newProductType === 'intermedia';
    const finalSku = newProductSku.trim() || generateNextSku(newProductType, newProductLine);

    const newProd: Product = {
      id: `prod-${Date.now()}`,
      sku: finalSku,
      name: newProductName.trim(),
      shortName: newProductShortName.trim() || newProductName.trim(),
      description: newProductDescription.trim(),
      prepNote: newProductPrepNote.trim() || undefined,
      price: isSub ? 0 : (parseFloat(newProductPrice) || newRecipeSuggestedPrice30),
      taxAffectation: isSub ? undefined : newProductTaxAffectation,
      targetCost: newRecipeEdibleCost,
      category: isSub ? 'cat-subrecetas-base' : newProductCategoryId,
      recipeType: newProductType,
      yieldUnit: isSub ? newProductYieldUnit : undefined,
      isActive: true,
      ui: {
        color: isSub ? 'purple' : newProductLine === 'linea-fria' ? 'cyan' : 'rose',
        bgClass: isSub
          ? 'bg-purple-500/10 hover:bg-purple-500/20'
          : newProductLine === 'linea-fria'
          ? 'bg-gradient-to-br from-cyan-500/20 to-blue-600/30'
          : 'bg-gradient-to-br from-rose-600/25 to-red-700/30',
        borderClass: isSub
          ? 'border-purple-500/40'
          : newProductLine === 'linea-fria' ? 'border-cyan-500/40' : 'border-rose-600/50',
        textClass: isSub ? 'text-purple-300' : newProductLine === 'linea-fria' ? 'text-cyan-100' : 'text-rose-100'
      },
      quickModifiers: isSub ? [] : newQuickModifiers,
      recipeBom: newBomItems,
      flavorSlots: newFlavorSlots.length > 0 ? newFlavorSlots : undefined,
      servingOptions: newServingOptions.length > 0 ? newServingOptions : undefined
    };

    addNewProductRecipe(newProd, isSub ? 'linea-caliente' : newProductLine, isSub ? 'cat-subrecetas-base' : newProductCategoryId);
    setShowNewRecipeModal(false);
    setSelectedProductId(newProd.id);
  };

  return (
    <div className={`w-full min-w-0 p-4 sm:p-6 flex flex-col ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'}`}>
      {/* Header */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
        <div>
          <span className={`text-[10px] font-mono uppercase tracking-wider font-bold ${isLight ? 'text-amber-600' : 'text-amber-400'}`}>
            Módulo de Ingeniería de Menú & Recetas
          </span>
          <h2 className="text-xl font-black flex items-center gap-2 mt-0.5">
            <SodaIcon name="recipe" size={22} />
            <span>Recetas (BOM) & Calculadora de Food Cost (45%)</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBulkImportModal(true)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl border font-black text-xs shadow transition-all active:scale-95 cursor-pointer ${
              isLight
                ? 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50 shadow-emerald-100'
                : 'bg-slate-900 border-emerald-600/40 text-emerald-400 hover:bg-slate-800'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
            <span>CARGA MASIVA EXCEL</span>
          </button>

          <button
            onClick={handleOpenNewRecipeModal}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>CREAR NUEVA RECETA</span>
          </button>
        </div>
      </div>

      {/* Master-Detail Layout de Recetas (3 Columnas: Categorías a la Izquierda, Catálogo al Centro, Receta Detallada a la Derecha) */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {/* COLUMNA 1: Panel Lateral de Categorías (Master) */}
        <div className={`w-full lg:w-60 xl:w-64 shrink-0 rounded-3xl border p-4 space-y-3 ${isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900 border-slate-800'}`}>
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-amber-500" />
              <span>Categorías</span>
            </h3>
            <button
              onClick={() => setShowAddCatModal(!showAddCatModal)}
              className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-0.5"
            >
              <Plus className="w-3 h-3 stroke-[3]" />
              <span>Nueva</span>
            </button>
          </div>

          {/* Formulario rápido para nueva categoría de receta */}
          {showAddCatModal && (
            <div className={`p-2.5 rounded-2xl border space-y-2 ${isLight ? 'bg-slate-50 border-amber-200' : 'bg-slate-950 border-amber-500/30'}`}>
              <input
                type="text"
                placeholder="Nombre de categoría..."
                value={newCatName}
                onChange={e => setNewCatName(e.target.value)}
                className={`w-full px-2.5 py-1.5 rounded-xl text-xs font-semibold border focus:outline-none focus:ring-1 focus:ring-amber-500 ${
                  isLight ? 'bg-white border-slate-300 text-slate-800' : 'bg-slate-900 border-slate-700 text-white'
                }`}
              />
              <select
                value={newCatLine}
                onChange={e => setNewCatLine(e.target.value)}
                className={`w-full px-2 py-1 rounded-xl text-xs font-bold border ${
                  isLight ? 'bg-white border-slate-300 text-slate-800' : 'bg-slate-900 border-slate-700 text-white'
                }`}
              >
                {menuConfig.lines.map(line => (
                  <option key={line.id} value={line.id}>
                    {line.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (newCatName.trim()) {
                      addRecipeCategory(newCatName.trim(), newCatLine);
                      setNewCatName('');
                      setShowAddCatModal(false);
                    }
                  }}
                  className="flex-1 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-[11px]"
                >
                  Guardar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddCatModal(false);
                    setNewCatName('');
                  }}
                  className="px-2 py-1 bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-lg text-[11px]"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Lista Vertical de Categorías de Receta */}
          <div className="space-y-1 max-h-[550px] overflow-y-auto pr-1">
            {[
              { id: 'all', name: 'Todas las Recetas', icon: '🍽️' },
              { id: 'base', name: 'Subrecetas Base', icon: '🥣' },
              ...menuCategories
            ].map(cat => {
              const count = getRecipeCategoryCount(cat.id);
              const isSelected = filterCategory === cat.id;

              return (
                <button
                  key={cat.id}
                  onClick={() => setFilterCategory(cat.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-xs font-bold transition-all text-left ${
                    isSelected
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 font-black'
                      : isLight
                      ? 'text-slate-700 hover:bg-slate-100'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span>{cat.icon}</span>
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold shrink-0 ${
                      isSelected
                        ? 'bg-slate-950/20 text-slate-950'
                        : isLight
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* COLUMNA 2: Lista Filtrada de Recetas (Centro) */}
        <div className={`w-full lg:w-72 xl:w-80 shrink-0 rounded-3xl border p-4 space-y-3 ${isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900 border-slate-800'}`}>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar receta o SKU..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                isLight ? 'bg-slate-50 border-slate-300 text-slate-900 shadow-sm placeholder:text-slate-400' : 'bg-slate-950 border-slate-700 text-white placeholder:text-slate-500'
              }`}
            />
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Platos ({filteredProducts.length})
            </span>
          </div>

          <div className="space-y-2 max-h-[550px] overflow-y-auto pr-1">
            {filteredProducts.map(prod => {
              const bomCost = calculateBomCost(prod.recipeBom);
              const fcPercent = prod.price > 0 ? Number(((bomCost / prod.price) * 100).toFixed(1)) : 0;
              const isSelected = prod.id === selectedProduct?.id;
              const isBase = prod.recipeType === 'base' || prod.recipeType === 'intermedia' || prod.sku.startsWith('SUB-');
              const isProdActive = prod.isActive !== false;

              return (
                <div
                  key={prod.id}
                  onClick={() => setSelectedProductId(prod.id)}
                  className={`p-3 rounded-2xl border cursor-pointer transition-all ${
                    isSelected
                      ? isLight
                        ? 'bg-amber-50 border-amber-500 shadow-md ring-2 ring-amber-500/30'
                        : 'bg-amber-500/20 border-amber-500 text-amber-200 shadow-md ring-1 ring-amber-500'
                      : isLight
                      ? 'bg-slate-50/80 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                      : 'bg-slate-950/60 border-slate-800/80 hover:bg-slate-800/60 text-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-[10px] font-mono font-bold ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>{prod.sku}</span>
                        {isBase && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30 font-mono font-bold">
                            Subreceta
                          </span>
                        )}
                        {!isProdActive && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 font-bold">
                            Pausado
                          </span>
                        )}
                      </div>
                      <h4 className={`font-black text-xs truncate mt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>{prod.name}</h4>
                    </div>
                    <span className={`font-black text-xs shrink-0 ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>
                      {isBase ? `1 ${prod.yieldUnit || 'kg'}` : `S/ ${prod.price.toFixed(2)}`}
                    </span>
                  </div>

                  <div className={`flex items-center justify-between text-[11px] mt-2 pt-1 border-t ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                    <span className={`font-mono text-[10px] ${isLight ? 'text-slate-600 font-semibold' : 'text-slate-400'}`}>Costo: S/ {bomCost.toFixed(2)}</span>
                    {!isBase && (
                      <span
                        className={`font-black text-[10px] px-1.5 py-0.2 rounded ${
                          fcPercent <= 30
                            ? isLight ? 'bg-emerald-100 text-emerald-800' : 'bg-emerald-500/20 text-emerald-400'
                            : fcPercent <= 45
                            ? isLight ? 'bg-amber-100 text-amber-800' : 'bg-amber-500/20 text-amber-400'
                            : isLight ? 'bg-rose-100 text-rose-800' : 'bg-rose-500/20 text-rose-400'
                        }`}
                      >
                        FC: {fcPercent}%
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* COLUMNA 3: Receta Detallada (Derecha) */}
        {selectedProduct && (
          <div className={`flex-1 min-w-0 rounded-3xl border p-5 sm:p-6 space-y-6 ${isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900 border-slate-800'}`}>
            {/* Header del Producto con Botón de Edición y Toggle Activo */}
            <div className={`flex flex-wrap items-start justify-between gap-3 pb-4 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
              <div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-mono font-bold uppercase ${isLight ? 'text-amber-600' : 'text-amber-400'}`}>
                    Receta Oficial (BOM)
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${isLight ? 'bg-slate-100 text-slate-700 border border-slate-200' : 'bg-slate-800 text-slate-300'}`}>
                    {selectedProduct.sku}
                  </span>
                  {(selectedProduct.recipeType === 'base' || selectedProduct.recipeType === 'intermedia' || selectedProduct.sku.startsWith('SUB-')) && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold border border-purple-500/30">
                      Subreceta Pre-elaborada
                    </span>
                  )}
                  {selectedProduct.isActive === false ? (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-600 dark:text-rose-400 font-bold border border-rose-500/30">
                      Inactiva (Oculta en POS)
                    </span>
                  ) : (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-bold border border-emerald-500/30">
                      Activa en POS
                    </span>
                  )}
                  {selectedProduct.taxAffectation === '20' && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-700 font-bold border border-sky-500/30">
                      Exonerado IGV (EXO)
                    </span>
                  )}
                  {selectedProduct.taxAffectation === '30' && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-700 font-bold border border-indigo-500/30">
                      Inafecto IGV (INA)
                    </span>
                  )}
                </div>
                <h3 className={`text-2xl font-black mt-1 ${isLight ? 'text-slate-900' : 'text-white'}`}>{selectedProduct.name}</h3>
                <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}`}>{selectedProduct.description}</p>
                {selectedProduct.prepNote && (
                  <div className={`mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold ${
                    isLight
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}>
                    <span>⚡ Barra KDS:</span>
                    <span>{selectedProduct.prepNote}</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3">
                {selectedProduct.recipeType !== 'base' && !selectedProduct.sku.startsWith('SUB-') ? (
                  <div className="text-right">
                    <span className={`text-xs font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>Precio Carta</span>
                    <div className={`text-2xl font-black ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>
                      S/ {selectedProduct.price.toFixed(2)}
                    </div>
                  </div>
                ) : (
                  <div className="text-right">
                    <span className={`text-xs font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>Rendimiento Batch</span>
                    <div className={`text-xl font-black ${isLight ? 'text-purple-700' : 'text-purple-400'}`}>
                      1.0 {selectedProduct.yieldUnit || 'kg'}
                    </div>
                  </div>
                )}

                {/* Botón Activar / Inactivar Receta */}
                <button
                  type="button"
                  onClick={() => handleToggleProductActive(selectedProduct)}
                  className={`px-3 py-2.5 rounded-2xl text-xs font-black border transition-all active:scale-95 ${
                    selectedProduct.isActive !== false
                      ? isLight
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-rose-500/20 hover:text-rose-300'
                      : isLight
                      ? 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-emerald-50 hover:text-emerald-800'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-emerald-500/20 hover:text-emerald-300'
                  }`}
                  title={selectedProduct.isActive !== false ? "Pausar receta para que no salga en mesas POS" : "Activar receta para venta en mesas POS"}
                >
                  {selectedProduct.isActive !== false ? '● Activa' : '○ Pausada'}
                </button>

                <button
                  onClick={() => openEditModal(selectedProduct)}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-all shadow-md active:scale-95"
                  title="Editar receta, ingredientes BOM y precio"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>EDITAR RECETA</span>
                </button>
              </div>
            </div>

            {/* Tarjetas de Métricas de Costeo Automático */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'}`}>
                <span className={`text-[10px] font-bold uppercase ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>Costo Insumos Salón</span>
                <div className={`text-xl font-black mt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>S/ {edibleCost.toFixed(2)}</div>
                <span className={`text-[10px] font-mono ${isLight ? 'text-slate-500' : 'text-slate-500'}`}>Food Cost puro (sin empaque)</span>
              </div>

              <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'}`}>
                <span className={`text-[10px] font-bold uppercase ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>Food Cost Real (Salón)</span>
                <div
                  className={`text-xl font-black mt-0.5 ${
                    currentFoodCostPercent <= 30
                      ? isLight ? 'text-emerald-700' : 'text-emerald-400'
                      : currentFoodCostPercent <= 45
                      ? isLight ? 'text-amber-700' : 'text-amber-400'
                      : isLight ? 'text-rose-700' : 'text-rose-400'
                  }`}
                >
                  {selectedProduct.recipeType === 'base' || selectedProduct.sku.startsWith('SUB-') ? 'N/A (Base)' : `${currentFoodCostPercent}%`}
                </div>
                <span className={`text-[10px] font-mono ${isLight ? 'text-slate-500' : 'text-slate-500'}`}>Meta: ≤ 30% | Techo: 45%</span>
              </div>

              <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-amber-50/70 border-amber-200 text-amber-900' : 'bg-amber-500/10 border-amber-500/30'}`}>
                <span className={`text-[10px] font-bold uppercase flex items-center gap-1 ${isLight ? 'text-amber-800' : 'text-amber-300'}`}>
                  <Sparkles className="w-3 h-3" /> Precio Sugerido (30%)
                </span>
                <div className={`text-xl font-black mt-0.5 ${isLight ? 'text-amber-900' : 'text-amber-400'}`}>
                  {selectedProduct.recipeType === 'base' || selectedProduct.sku.startsWith('SUB-') ? 'N/A (Pre-elaborado)' : `S/ ${suggestedMinPrice30.toFixed(2)}`}
                </div>
                <span className={`text-[10px] font-mono ${isLight ? 'text-amber-700/80' : 'text-amber-200/70'}`}>
                  Piso Quiebre (45%): S/ {floorPrice45.toFixed(2)}
                </span>
              </div>

              <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-cyan-50/70 border-cyan-200 text-cyan-900' : 'bg-cyan-500/10 border-cyan-500/30'}`}>
                <span className={`text-[10px] font-bold uppercase flex items-center gap-1 ${isLight ? 'text-cyan-800' : 'text-cyan-300'}`}>
                  <SodaIcon name="bag" size={14} /> Descartables Llevar
                </span>
                <div className={`text-xl font-black mt-0.5 ${isLight ? 'text-cyan-900' : 'text-cyan-400'}`}>
                  S/ {disposablesCost.toFixed(2)}
                </div>
                <span className={`text-[10px] font-mono ${isLight ? 'text-cyan-700/80' : 'text-cyan-200/70'}`}>
                  Total Llevar: S/ {totalBOMCost.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Radiografía Didáctica de Food Cost (Colorfigures) */}
            <div className="cf-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-slate-500">
                    Radiografía Visual del Escandallo (BOM)
                  </span>
                  <h4 className="text-sm font-black">
                    Composición de Costos vs. Margen Bruto
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    La base coloreada representa el <b>% de Food Cost</b> (insumos) y la parte verde superior el <b>% de Margen Bruto</b> sobre el 100% del precio de venta.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCupXray(prev => !prev)}
                    className={`cf-pill cursor-pointer transition-all ${
                      showCupXray
                        ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/50 font-black'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    {showCupXray ? '● Rayos X ON' : '○ Rayos X OFF'}
                  </button>
                  {showCupXray && (
                    <button
                      type="button"
                      onClick={() => setShowCupLabels(prev => !prev)}
                      className={`cf-pill cursor-pointer transition-all ${
                        showCupLabels
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/50 font-black'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    >
                      {showCupLabels ? '● Etiquetas' : '○ Sin etiquetas'}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <div className="flex justify-center">
                  <ColorFigure
                    figureId="foodCostCup"
                    data={foodCostCupData}
                    brandHex={brandHex}
                    raw={true}
                    hand={true}
                    fitKey={`foodcup-v3-${showCupXray}-${showCupLabels}`}
                    className="w-full max-w-[270px] aspect-[4/3]"
                    ariaLabel={`Vaso de Food Cost para ${selectedProduct.name}`}
                  />
                </div>

                <div className="space-y-2.5">
                  {foodCostCupData.layers.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">
                      Esta receta aún no tiene insumos con costo registrado en su BOM.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-1.5">
                      {foodCostCupData.layers.map((layer, idx) => (
                        <div
                          key={idx}
                          className="cf-card-soft px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full border border-[#231e16]/70 shrink-0"
                              style={{ backgroundColor: layer.color }}
                            />
                            <span className="font-bold truncate" title={layer.label}>{layer.label}</span>
                          </div>
                          <div className="flex items-center gap-2 font-mono shrink-0">
                            <span className="text-[11px] text-slate-500">{layer.pct}%</span>
                            <span className="font-black">S/ {layer.cost.toFixed(2)}</span>
                          </div>
                        </div>
                      ))}

                      {!foodCostCupData.isSubrecipe && selectedProduct.price > 0 && (
                        <div className="cf-card-soft px-3 py-1.5 flex items-center justify-between gap-2 text-xs border-emerald-500/40">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-3 h-3 rounded-full border border-[#231e16]/70 bg-[#93d3b0] shrink-0" />
                            <span className="font-bold truncate">Margen Bruto (Salón)</span>
                          </div>
                          <div className="flex items-center gap-2 font-mono shrink-0">
                            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                              {foodCostCupData.marginPct}%
                            </span>
                            <span className="font-black text-emerald-600 dark:text-emerald-400">
                              S/ {Math.max(0, selectedProduct.price - edibleCost).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* SECCIÓN 1: Insumos Comestibles (Receta Base de Salón) */}
            <div className="space-y-2">
              <h4 className={`text-xs font-black uppercase tracking-wider flex items-center justify-between ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                <span className="flex items-center gap-1.5">
                  <span>🍽️</span> Insumos Comestibles (Receta Base de Salón)
                </span>
                <span className={`text-[11px] font-semibold ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                  {edibleBomItems.length} insumos | Subtotal: S/ {edibleCost.toFixed(2)}
                </span>
              </h4>

              <div className={`border rounded-2xl overflow-hidden divide-y ${isLight ? 'border-slate-200 divide-slate-200' : 'border-slate-800 divide-slate-800'}`}>
                <div className={`px-4 py-2 text-[11px] font-bold grid grid-cols-12 gap-2 ${isLight ? 'bg-slate-100 text-slate-700 font-extrabold' : 'bg-slate-950/80 text-slate-400'}`}>
                  <span className="col-span-5">Insumo Comestible</span>
                  <span className="col-span-2 text-center">Cantidad</span>
                  <span className="col-span-2 text-right">Costo Unit.</span>
                  <span className="col-span-3 text-right">Costo Parcial</span>
                </div>

                {edibleBomItems.map((bom, idx) => {
                  const ing = ingredients.find(i => i.id === bom.ingredientId);
                  const partialCost = ing ? ing.costPerUnit * bom.quantity : 0;

                  return (
                    <div
                      key={idx}
                      className={`px-4 py-2.5 text-xs grid grid-cols-12 gap-2 items-center transition-colors ${
                        isLight ? 'bg-white hover:bg-slate-50 text-slate-800' : 'bg-slate-950/40 hover:bg-slate-800/30 text-white'
                      }`}
                    >
                      <div className="col-span-5">
                        <div className={`font-bold flex items-center gap-1.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>
                          <span>{ing?.name || bom.ingredientId}</span>
                          {(ing?.itemType === 'subreceta' || ing?.isIntermediateRecipe) && (
                            <span className="text-[9px] bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30 px-1.5 py-0.2 rounded font-mono font-bold">
                              Subreceta
                            </span>
                          )}
                        </div>
                        <span className={`text-[10px] font-mono ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                          Cód: {ing?.code || 'N/A'}
                        </span>
                      </div>

                      <div className={`col-span-2 text-center font-black ${isLight ? 'text-amber-800' : 'text-amber-300'}`}>
                        {bom.quantity} {bom.unit}
                      </div>

                      <div className={`col-span-2 text-right font-mono ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                        S/ {ing ? ing.costPerUnit.toFixed(2) : '0.00'}/{ing?.unit || bom.unit}
                      </div>

                      <div className={`col-span-3 text-right font-black font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
                        S/ {partialCost.toFixed(2)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SECCIÓN INTERMEDIA: Ranuras de Insumo Variable / A Elección (si aplica) */}
            {selectedProduct.flavorSlots && selectedProduct.flavorSlots.length > 0 && (
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                    <span>✨</span> Opciones & Variantes a Elección ({selectedProduct.flavorSlots.length} ranuras)
                  </h4>
                  <span className="text-[11px] font-bold text-cyan-400 font-mono">
                    Costo Proyectado: S/ {slotsCost.toFixed(2)}
                  </span>
                </div>

                <div className={`border rounded-2xl overflow-hidden divide-y ${isLight ? 'border-cyan-200 divide-cyan-100' : 'border-cyan-900/40 divide-cyan-900/30'}`}>
                  {selectedProduct.flavorSlots.map((slot, sIdx) => {
                    const slotCost = calculateFlavorSlotProjectedCost(slot, ingredients);
                    return (
                      <div
                        key={sIdx}
                        className={`px-4 py-2.5 text-xs flex items-center justify-between transition-colors ${
                          isLight ? 'bg-white hover:bg-cyan-50/50 text-slate-800' : 'bg-slate-950/40 hover:bg-slate-800/30 text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-400 font-bold flex items-center justify-center text-[10px]">
                            {slot.slotIndex + 1}
                          </span>
                          <div>
                            <div className="font-bold flex items-center gap-1.5">
                              <span>{slot.label}</span>
                              <span className="text-[9px] bg-cyan-500/15 text-cyan-400 px-1.5 py-0.2 rounded font-mono font-semibold">
                                {slot.category === 'panaderia' ? '🥖 Panadería' : slot.category === 'lacteos' ? '🍨 Helados/Lácteos' : slot.category || 'Variantes'}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Elección obligatoria en la comanda del POS
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-bold text-cyan-400 font-mono">
                            {slot.quantity} {slot.unit}
                          </span>
                          <span className="text-[11px] font-mono text-emerald-400 font-bold">
                            ~S/ {slotCost.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SECCIÓN 2: Descartables Asociados (Para Llevar / Delivery) */}
            <div className="space-y-2 pt-2">
              <h4 className={`text-xs font-black uppercase tracking-wider flex items-center justify-between ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                <span className="flex items-center gap-1.5">
                  <span>🛍️</span> Descartables Asociados (Para Llevar / Delivery)
                </span>
                <span className={`text-[11px] font-semibold ${isLight ? 'text-cyan-800' : 'text-cyan-300'}`}>
                  {disposableBomItems.length} descartables | Costo Empaque: S/ {disposablesCost.toFixed(2)}
                </span>
              </h4>

              {disposableBomItems.length === 0 ? (
                <div className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-900/50 border-slate-800 text-slate-400'}`}>
                  <span>📦</span>
                  <span>Sin descartables específicos asignados. Si el cliente pide para llevar, el sistema usará los descartables estándar por defecto.</span>
                </div>
              ) : (
                <div className={`border rounded-2xl overflow-hidden divide-y ${isLight ? 'border-cyan-200 divide-cyan-100' : 'border-cyan-900/40 divide-cyan-900/30'}`}>
                  <div className={`px-4 py-2 text-[11px] font-bold grid grid-cols-12 gap-2 ${isLight ? 'bg-cyan-50 text-cyan-900 font-extrabold' : 'bg-cyan-950/40 text-cyan-300'}`}>
                    <span className="col-span-5">Empaque / Envase</span>
                    <span className="col-span-2 text-center">Cantidad</span>
                    <span className="col-span-2 text-right">Costo Unit.</span>
                    <span className="col-span-3 text-right">Costo Parcial</span>
                  </div>

                  {disposableBomItems.map((bom, idx) => {
                    const ing = ingredients.find(i => i.id === bom.ingredientId);
                    const partialCost = ing ? ing.costPerUnit * bom.quantity : 0;

                    return (
                      <div
                        key={idx}
                        className={`px-4 py-2.5 text-xs grid grid-cols-12 gap-2 items-center transition-colors ${
                          isLight ? 'bg-white hover:bg-cyan-50/50 text-slate-800' : 'bg-slate-950/40 hover:bg-slate-800/30 text-white'
                        }`}
                      >
                        <div className="col-span-5">
                          <div className={`font-bold flex items-center gap-1.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>
                            <span>{ing?.name || bom.ingredientId}</span>
                            <span className="text-[9px] bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 px-1.5 py-0.2 rounded font-mono font-bold">
                              Descartable
                            </span>
                          </div>
                          <span className={`text-[10px] font-mono ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                            Cód: {ing?.code || 'N/A'}
                          </span>
                        </div>

                        <div className={`col-span-2 text-center font-black ${isLight ? 'text-cyan-800' : 'text-cyan-300'}`}>
                          {bom.quantity} {bom.unit}
                        </div>

                        <div className={`col-span-2 text-right font-mono ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                          S/ {ing ? ing.costPerUnit.toFixed(2) : '0.00'}/{ing?.unit || bom.unit}
                        </div>

                        <div className={`col-span-3 text-right font-black font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
                          S/ {partialCost.toFixed(2)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SECCIÓN 3: Personalizaciones & Toppings de la Carta (Modificadores) */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                  <span>✨</span> Personalizaciones & Toppings de Carta
                </h4>
                <button
                  type="button"
                  onClick={() => openEditModal(selectedProduct)}
                  className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Configurar Toppings</span>
                </button>
              </div>

              {(!selectedProduct.quickModifiers || selectedProduct.quickModifiers.length === 0) ? (
                <div className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between ${isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-950/50 border-slate-800 text-slate-400'}`}>
                  <span>Sin personalizaciones asignadas. Puedes agregar opciones como Sin Azúcar, Chantilly o Helado.</span>
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedProduct)}
                    className="text-amber-500 font-bold text-[11px] hover:underline"
                  >
                    + Añadir Modificadores
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {selectedProduct.quickModifiers.map(mod => {
                    const isSinAzucar = mod.id === 'mod-sin-azucar' || mod.label.toLowerCase().includes('sin azucar') || mod.label.toLowerCase().includes('sin azúcar');
                    return (
                      <div
                        key={mod.id}
                        className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${
                          isLight ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-950 border-slate-800 text-white'
                        }`}
                      >
                        <div>
                          <div className="font-bold flex items-center gap-1">
                            <span>{mod.label}</span>
                            {isSinAzucar && (
                              <span className="text-[9px] px-1 rounded bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 font-bold border border-cyan-500/30">
                                Anula azúcar
                              </span>
                            )}
                            {mod.hasVariants && (
                              <span className="text-[9px] px-1 rounded bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 font-bold border border-cyan-500/30">
                                ✨ En POS
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-mono text-emerald-600 font-bold">
                            {mod.priceDelta > 0 ? `+S/ ${mod.priceDelta.toFixed(2)}` : 'Sin recargo'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SECCIÓN INTERMEDIA: Opciones de Presentación / Servido (si aplica) */}
            {selectedProduct.servingOptions && selectedProduct.servingOptions.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                  <span>🍽️</span> Opciones de Presentación / Servido ({selectedProduct.servingOptions.length})
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedProduct.servingOptions.map(srv => {
                    const disposablesList = (srv.disposables && srv.disposables.length > 0)
                      ? srv.disposables
                      : srv.ingredientId
                      ? [{ ingredientId: srv.ingredientId, quantity: 1 }]
                      : [];

                    return (
                      <div
                        key={srv.id}
                        className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${
                          isLight ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-950 border-slate-800 text-white'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold">{getServingEmoji(srv.name, srv.visualKind)} {srv.name}</span>
                            {getEffectiveBomMultiplier(srv) !== 1 && (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 font-mono text-[10px] font-black">
                                ×{getEffectiveBomMultiplier(srv)} BOM
                              </span>
                            )}
                          </div>
                          {disposablesList.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {disposablesList.map((d, di) => {
                                const ing = ingredients.find(i => i.id === d.ingredientId);
                                return (
                                  <span
                                    key={di}
                                    className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${
                                      isLight ? 'bg-slate-200/80 text-slate-700' : 'bg-slate-900 border border-slate-700 text-slate-300'
                                    }`}
                                  >
                                    📦 {d.quantity} {ing?.unit || 'und'} de {ing?.name || d.ingredientId}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-mono">
                              🍽️ Vajilla reutilizable (sin consumo de descartable)
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-emerald-500 font-bold text-xs shrink-0 ml-2">
                          {srv.priceDelta && srv.priceDelta > 0 ? `+S/ ${srv.priceDelta.toFixed(2)}` : 'Sin recargo'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SECCIÓN 4: Notas de Preparación / Descripción de Carta */}
            {selectedProduct.description && (
              <div className={`p-3.5 rounded-2xl border text-xs space-y-1 ${isLight ? 'bg-amber-50/50 border-amber-200 text-slate-800' : 'bg-slate-950 border-slate-800 text-slate-300'}`}>
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 block">
                  📝 Notas de Preparación & Servicio:
                </span>
                <p className="text-xs leading-relaxed italic">
                  "{selectedProduct.description}"
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      <RecipeCreateModal
        isOpen={showNewRecipeModal}
        isLight={isLight}
        onClose={() => setShowNewRecipeModal(false)}
        onSubmit={handleSaveRecipe}
        menuConfig={menuConfig}
        ingredients={ingredients}
        disposableIngredients={disposableIngredients}
        ingredientCategories={ingredientCategories}
        toppingsMaster={toppingsMaster}
        ingredientOptions={ingredientOptions}
        toppingOptions={toppingOptions}
        availableIngredientCategories={availableIngredientCategories}
        generateNextSku={generateNextSku}
        newRecipeActiveTab={newRecipeActiveTab}
        setNewRecipeActiveTab={setNewRecipeActiveTab}
        newProductType={newProductType}
        setNewProductType={setNewProductType}
        newProductName={newProductName}
        setNewProductName={setNewProductName}
        newProductShortName={newProductShortName}
        setNewProductShortName={setNewProductShortName}
        newProductLine={newProductLine}
        setNewProductLine={setNewProductLine}
        newProductPrice={newProductPrice}
        setNewProductPrice={setNewProductPrice}
        showTaxAffectation={showTaxAffectationConfig}
        newProductTaxAffectation={newProductTaxAffectation}
        setNewProductTaxAffectation={setNewProductTaxAffectation}
        newProductYieldUnit={newProductYieldUnit}
        setNewProductYieldUnit={setNewProductYieldUnit}
        newProductSku={newProductSku}
        setNewProductSku={setNewProductSku}
        newProductCategoryId={newProductCategoryId}
        setNewProductCategoryId={setNewProductCategoryId}
        newProductPrepNote={newProductPrepNote}
        setNewProductPrepNote={setNewProductPrepNote}
        newProductDescription={newProductDescription}
        setNewProductDescription={setNewProductDescription}
        tempIngId={tempIngId}
        setTempIngId={setTempIngId}
        tempQty={tempQty}
        setTempQty={setTempQty}
        onAddBomItem={handleAddBomItem}
        onRemoveBomItem={handleRemoveBomItem}
        newBomItems={newBomItems}
        newFlavorSlots={newFlavorSlots}
        setNewFlavorSlots={setNewFlavorSlots}
        newQuickModifiers={newQuickModifiers}
        setNewQuickModifiers={setNewQuickModifiers}
        newModBaseLabel={newModBaseLabel}
        setNewModBaseLabel={setNewModBaseLabel}
        newSelectedToppingId={newSelectedToppingId}
        setNewSelectedToppingId={setNewSelectedToppingId}
        newServingOptions={newServingOptions}
        setNewServingOptions={setNewServingOptions}
        newRecipeEdibleCost={newRecipeEdibleCost}
        newRecipeCost={newRecipeCost}
        newRecipeSuggestedPrice30={newRecipeSuggestedPrice30}
        newRecipeFloorPrice45={newRecipeFloorPrice45}
      />

      <RecipeEditModal
        isOpen={showEditModal}
        isLight={isLight}
        selectedProduct={selectedProduct || null}
        onClose={() => setShowEditModal(false)}
        onSubmit={handleSaveEditedRecipe}
        ingredients={ingredients}
        disposableIngredients={disposableIngredients}
        ingredientCategories={ingredientCategories}
        toppingsMaster={toppingsMaster}
        ingredientOptions={ingredientOptions}
        toppingOptions={toppingOptions}
        availableIngredientCategories={availableIngredientCategories}
        editRecipeActiveTab={editRecipeActiveTab}
        setEditRecipeActiveTab={setEditRecipeActiveTab}
        editProductName={editProductName}
        setEditProductName={setEditProductName}
        editProductShortName={editProductShortName}
        setEditProductShortName={setEditProductShortName}
        editProductPrice={editProductPrice}
        setEditProductPrice={setEditProductPrice}
        showTaxAffectation={showTaxAffectationConfig}
        editProductTaxAffectation={editProductTaxAffectation}
        setEditProductTaxAffectation={setEditProductTaxAffectation}
        editProductPrepNote={editProductPrepNote}
        setEditProductPrepNote={setEditProductPrepNote}
        editProductDescription={editProductDescription}
        setEditProductDescription={setEditProductDescription}
        editTempIngId={editTempIngId}
        setEditTempIngId={setEditTempIngId}
        editTempQty={editTempQty}
        setEditTempQty={setEditTempQty}
        onAddEditBomItem={handleAddEditBomItem}
        onRemoveEditBomItem={handleRemoveEditBomItem}
        editBomItems={editBomItems}
        editFlavorSlots={editFlavorSlots}
        setEditFlavorSlots={setEditFlavorSlots}
        editQuickModifiers={editQuickModifiers}
        setEditQuickModifiers={setEditQuickModifiers}
        newModLabel={newModLabel}
        setNewModLabel={setNewModLabel}
        selectedToppingId={selectedToppingId}
        setSelectedToppingId={setSelectedToppingId}
        editServingOptions={editServingOptions}
        setEditServingOptions={setEditServingOptions}
      />
      {/* Modal de carga masiva por Excel (.xlsx) */}
      {showBulkImportModal && (
        <BulkExcelImportModal
          domain="recipes"
          onClose={() => setShowBulkImportModal(false)}
        />
      )}
    </div>
  );
};
