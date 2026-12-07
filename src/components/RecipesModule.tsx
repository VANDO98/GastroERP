import React, { useState, useMemo } from 'react';
import {
  BookOpen,
  Plus,
  Sparkles,
  Search,
  Edit3,
  Filter,
  ClipboardList,
  ArrowRight,
  ArrowLeft
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Product, BomItem, QuickModifier, FlavorSlotConfig, ServingOptionConfig } from '../types';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';
import { ColorFigure } from './ui/ColorFigure';
import { SodaIcon } from './ui/SodaIcons';
import type { FoodCostCupData, FoodCostLayer } from '../lib/colorfigures/figures';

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
  const [editProductDescription, setEditProductDescription] = useState<string>('');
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
    if (type === 'base' || type === 'intermedia') {
      const subList = allProducts.filter(p => p.sku.startsWith('SUB-'));
      const maxNum = subList.reduce((max, p) => {
        const num = parseInt(p.sku.replace('SUB-', ''), 10);
        return !isNaN(num) && num > max ? num : max;
      }, 0);
      return `SUB-${String(maxNum + 1).padStart(3, '0')}`;
    }
    const lineObj = menuConfig.lines.find(l => l.id === line);
    const lineCode = (lineObj?.name || line || 'REC').substring(0, 3).toUpperCase().replace(/[^A-Z]/g, '') || 'REC';
    const prefix = lineCode.length >= 2 ? lineCode : 'REC';
    const list = allProducts.filter(p => p.sku.startsWith(prefix + '-'));
    const maxNum = list.reduce((max, p) => {
      const num = parseInt(p.sku.replace(prefix + '-', ''), 10);
      return !isNaN(num) && num > max ? num : max;
    }, 0);
    return `${prefix}-${String(maxNum + 1).padStart(2, '0')}`;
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
    return bomItems.reduce((acc, bom) => {
      const ing = ingredients.find(i => i.id === bom.ingredientId);
      return acc + (ing ? ing.costPerUnit * bom.quantity : 0);
    }, 0);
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

  // Calcular el costo proyectado individual de un slot según los insumos permitidos o su categoría
  const calculateSlotCost = (slot: FlavorSlotConfig) => {
    let allowed: typeof ingredients = [];
    if (slot.allowedIngredientIds && slot.allowedIngredientIds.length > 0) {
      allowed = ingredients.filter(i => slot.allowedIngredientIds!.includes(i.id));
    } else if (slot.category && slot.category !== 'todas') {
      allowed = ingredients.filter(i => i.category === slot.category);
    } else {
      allowed = ingredients.filter(i => i.category === 'helados');
    }
    const avg = allowed.length > 0
      ? allowed.reduce((sum, ing) => sum + ing.costPerUnit, 0) / allowed.length
      : (slot.unit === 'und' ? 0.50 : 11.0);
    return Number((avg * slot.quantity).toFixed(2));
  };

  // Costo proyectado total de ranuras de sabores variables
  const calculateSlotsCost = (slots: FlavorSlotConfig[] = []) => {
    return slots.reduce((acc, slot) => acc + calculateSlotCost(slot), 0);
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
  const foodCostCupData = useMemo<FoodCostCupData>(() => {
    const isSub = Boolean(
      selectedProduct &&
        (selectedProduct.recipeType === 'base' ||
          selectedProduct.recipeType === 'intermedia' ||
          selectedProduct.sku.startsWith('SUB-'))
    );
    const LAYER_COLORS = ['#ef6a4c', '#f4b829', '#3aa57a', '#5a79c2', '#8c6bb5'];
    const rawEntries: Array<{ label: string; cost: number }> = [];

    edibleBomItems.forEach(b => {
      const ing = ingredients.find(i => i.id === b.ingredientId);
      const cost = ing ? ing.costPerUnit * b.quantity : 0;
      if (cost > 0.001) {
        const shortName = (ing?.name || b.ingredientId).split(' ').slice(0, 2).join(' ');
        rawEntries.push({ label: shortName, cost });
      }
    });

    if (slotsCost > 0.001) {
      rawEntries.push({ label: 'Variantes', cost: slotsCost });
    }
    if (!isSub && disposablesCost > 0.001) {
      rawEntries.push({ label: 'Descartables', cost: disposablesCost });
    }

    rawEntries.sort((a, b) => b.cost - a.cost);
    const top = rawEntries.slice(0, 4);
    const restCost = rawEntries.slice(4).reduce((acc, x) => acc + x.cost, 0);
    if (restCost > 0.001) {
      top.push({ label: 'Otros insumos', cost: restCost });
    }

    const refPrice = isSub ? Math.max(edibleCost, 0.01) : Math.max(selectedProduct?.price || 0, 0.01);
    const layers: FoodCostLayer[] = top.map((item, idx) => ({
      label: item.label,
      cost: Number(item.cost.toFixed(2)),
      pct: Number(((item.cost / refPrice) * 100).toFixed(1)),
      color: LAYER_COLORS[idx % LAYER_COLORS.length]
    }));

    const marginPct = isSub ? 0 : Math.max(0, Number((100 - currentFoodCostPercent).toFixed(1)));

    return {
      layers,
      marginPct,
      foodCostPct: currentFoodCostPercent,
      price: selectedProduct?.price || 0,
      totalCost: edibleCost,
      xray: showCupXray,
      showLabels: showCupLabels,
      isSubrecipe: isSub
    };
  }, [
    selectedProduct,
    edibleBomItems,
    slotsCost,
    disposablesCost,
    edibleCost,
    currentFoodCostPercent,
    ingredients,
    showCupXray,
    showCupLabels
  ]);

  // Iniciar edición de receta existente
  const openEditModal = (prod: Product) => {
    setEditProductName(prod.name);
    setEditProductShortName(prod.shortName || prod.name);
    setEditProductPrice(prod.price.toString());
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
    <div className={`flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'}`}>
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

        <button
          onClick={handleOpenNewRecipeModal}
          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 transition-all active:scale-95"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>CREAR NUEVA RECETA</span>
        </button>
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
                    const slotCost = calculateSlotCost(slot);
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
                          <span className="font-bold block">{srv.name}</span>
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

      {/* ================= MODAL DE NUEVA RECETA ================= */}
      {showNewRecipeModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-5">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-7 max-w-5xl w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 max-h-[92vh] overflow-y-auto">
            {/* Cabecera del Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500/15 text-amber-400 rounded-2xl">
                  <BookOpen className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-black text-xl text-white">
                    {newProductType === 'base' || newProductType === 'intermedia'
                      ? 'Crear Subreceta / Pre-elaborado'
                      : 'Crear Nueva Receta / Plato en Carta'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Define la ficha técnica, composición de insumos (BOM) y personalizaciones para el POS
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewRecipeModal(false)}
                className="w-9 h-9 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center font-bold transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Selector de Pestañas / Pasos */}
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => setNewRecipeActiveTab('bom')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                  newRecipeActiveTab === 'bom'
                    ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <ClipboardList className="w-4 h-4" />
                <span>1. Ficha del Plato & Insumos (BOM)</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                    newRecipeActiveTab === 'bom' ? 'bg-slate-950 text-amber-300' : 'bg-slate-900 text-slate-400'
                  }`}
                >
                  {newBomItems.length + newFlavorSlots.length}
                </span>
              </button>

              {newProductType === 'final' && (
                <button
                  type="button"
                  onClick={() => setNewRecipeActiveTab('options')}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                    newRecipeActiveTab === 'options'
                      ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>2. Toppings & Servido (POS)</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                      newRecipeActiveTab === 'options' ? 'bg-slate-950 text-cyan-300' : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    {newQuickModifiers.length + newServingOptions.length}
                  </span>
                </button>
              )}
            </div>

            <form onSubmit={handleSaveRecipe} className="space-y-4">
              {/* ================= PESTAÑA 1: FICHA & BOM ================= */}
              {newRecipeActiveTab === 'bom' && (
                <div className="space-y-4 animate-in fade-in">
                  {/* Datos Maestros del Plato / Receta */}
                  <div className="p-4 bg-slate-950/70 rounded-2xl border border-slate-800/90 space-y-3">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                      Datos Generales de Carta & Clasificación:
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1">Tipo de Creación</label>
                        <select
                          value={newProductType}
                          onChange={e => {
                            const val = e.target.value as any;
                            setNewProductType(val);
                            setNewProductSku(generateNextSku(val, newProductLine));
                            if (val === 'base') setNewRecipeActiveTab('bom');
                          }}
                          className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none"
                        >
                          <option value="final">🍽️ Receta Final (Plato en Carta)</option>
                          <option value="base">🥣 Subreceta / Pre-elaborado (Stock)</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-300 mb-1">
                          {newProductType === 'base' || newProductType === 'intermedia'
                            ? 'Nombre de la Subreceta *'
                            : 'Nombre Completo (Carta / Clientes) *'}
                        </label>
                        <input
                          type="text"
                          required
                          placeholder={
                            newProductType === 'base' || newProductType === 'intermedia'
                              ? 'Ej. Pulpa de Mango Congelada'
                              : 'Ej. Sándwich Mixto Caliente Especial'
                          }
                          value={newProductName}
                          onChange={e => setNewProductName(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      {newProductType === 'final' ? (
                        <>
                          <div className="sm:col-span-2 min-w-0">
                            <label className="block text-xs font-bold text-amber-400 mb-1 flex items-center justify-between">
                              <span>Nombre Corto (Comanda / KDS)</span>
                              <span className="text-[10px] text-slate-400 font-normal">Para barra (&lt; 3 min)</span>
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. Mixto Caliente"
                              value={newProductShortName}
                              onChange={e => setNewProductShortName(e.target.value)}
                              className="w-full bg-slate-900 border border-amber-500/50 text-amber-200 rounded-xl p-2.5 text-xs font-bold focus:outline-none placeholder-amber-400/30"
                            />
                          </div>

                          <div className="min-w-0">
                            <label className="block text-xs font-bold text-slate-300 mb-1">Línea Operativa</label>
                            <select
                              value={newProductLine}
                              onChange={e => {
                                const l = e.target.value;
                                setNewProductLine(l);
                                setNewProductSku(generateNextSku('final', l));
                                const lineObj = menuConfig.lines.find(x => x.id === l);
                                if (lineObj && lineObj.categories.length > 0) {
                                  setNewProductCategoryId(lineObj.categories[0].id);
                                }
                              }}
                              className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none"
                            >
                              {menuConfig.lines.map(line => (
                                <option key={line.id} value={line.id}>
                                  {line.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="min-w-0">
                            <label className="block text-xs font-bold text-slate-300 mb-1">Precio Carta (S/)</label>
                            <input
                              type="number"
                              step="any"
                              required
                              value={newProductPrice}
                              onChange={e => setNewProductPrice(e.target.value)}
                              className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                            />
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="sm:col-span-2">
                            <label className="block text-xs font-bold text-purple-300 mb-1">
                              Unidad de Rendimiento del Batch:
                            </label>
                            <select
                              value={newProductYieldUnit}
                              onChange={e => setNewProductYieldUnit(e.target.value as any)}
                              className="w-full bg-purple-950/60 border border-purple-500/50 text-white rounded-xl p-2.5 text-xs font-bold"
                            >
                              <option value="kg">Kilos (kg)</option>
                              <option value="L">Litros (L)</option>
                              <option value="und">Unidades (und)</option>
                            </select>
                          </div>

                          <div className="sm:col-span-2 flex flex-col justify-end">
                            <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between text-xs">
                              <span className="text-slate-400 font-medium">SKU Operativo:</span>
                              <span className="font-mono font-bold text-amber-400">{newProductSku}</span>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Fila de SKU y Categoría si es final */}
                    {newProductType === 'final' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-bold text-slate-300 mb-1">Categoría en Menú</label>
                          <select
                            value={newProductCategoryId}
                            onChange={e => setNewProductCategoryId(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none"
                          >
                            {menuConfig.lines
                              .find(l => l.id === newProductLine)
                              ?.categories.map(c => (
                                <option key={c.id} value={c.id}>
                                  {c.icon || '🏷️'} {c.name}
                                </option>
                              )) || (
                              <option value="">Sin categorías disponibles</option>
                            )}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-300 mb-1">Código SKU (Secuencial)</label>
                          <input
                            type="text"
                            required
                            value={newProductSku}
                            onChange={e => setNewProductSku(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 text-white font-mono rounded-xl p-2.5 text-xs font-bold focus:outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {/* Paso Rápido de Barra para KDS */}
                    <div>
                      <label className={`block text-xs font-bold mb-1 flex items-center justify-between ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                        <span>⚡ Paso Rápido de Barra (KDS - Opcional)</span>
                        <span className="text-[10px] text-slate-400 font-normal">Aparece en la comanda del operario</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Ej. Licuar 35s con 4 cubos de hielo, servir frío"
                        value={newProductPrepNote}
                        onChange={e => setNewProductPrepNote(e.target.value)}
                        className={`w-full rounded-xl p-2.5 text-xs font-medium border focus:outline-none focus:border-amber-500 ${
                          isLight ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400' : 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-500'
                        }`}
                      />
                    </div>

                    {/* Notas de Preparación / Descripción de Carta */}
                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1 flex items-center justify-between">
                        <span>Notas de Preparación / Descripción de Carta (Opcional)</span>
                        <span className="text-[10px] text-slate-400 font-normal">Instrucciones para barra o detalle en carta</span>
                      </label>
                      <textarea
                        rows={2}
                        placeholder="Ej. Licuar a velocidad media. Servir con sorbete de papel y rodaja de limón..."
                        value={newProductDescription}
                        onChange={e => setNewProductDescription(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-medium focus:outline-none focus:border-amber-500 resize-none"
                      />
                    </div>
                  </div>

                  {/* Constructor de Insumos BOM — Búsqueda Inteligente (PRIMERO) */}
                  <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="text-xs font-black text-amber-300 uppercase tracking-wider block">
                          Composición de Insumos & Subrecetas (BOM) — Búsqueda Inteligente
                        </label>
                        <p className="text-[11px] text-slate-400">
                          Agrega los insumos o subrecetas que componen esta receta base.
                        </p>
                      </div>
                      <span className="text-xs font-bold text-slate-400 font-mono">
                        {newBomItems.length} componentes
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      <div className="flex-1 min-w-0">
                        <SearchableSelect
                          options={ingredientOptions}
                          value={tempIngId}
                          onChange={setTempIngId}
                          placeholder="Escribe para buscar insumo o subreceta..."
                          searchPlaceholder="Buscar por nombre, código o categoría..."
                          isLight={isLight}
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          step="any"
                          placeholder="Cant."
                          value={tempQty}
                          onChange={e => setTempQty(e.target.value)}
                          className="w-24 bg-slate-900 border border-slate-700 text-white font-bold rounded-xl p-2 text-xs focus:outline-none text-center"
                        />

                        <button
                          type="button"
                          onClick={handleAddBomItem}
                          className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap active:scale-95 shadow transition-all flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5 stroke-[3]" />
                          <span>Añadir</span>
                        </button>
                      </div>
                    </div>

                    {/* Lista / Tabla de Insumos Añadidos */}
                    {newBomItems.length === 0 ? (
                      <div className="p-4 bg-slate-900/60 rounded-xl text-center text-xs text-slate-500 italic border border-slate-800">
                        No hay insumos añadidos a la composición BOM aún.
                      </div>
                    ) : (
                      <div className="space-y-1.5 mt-2 max-h-60 overflow-y-auto pr-1">
                        {newBomItems.map((b, i) => {
                          const ing = ingredients.find(ing => ing.id === b.ingredientId);
                          const cost = (ing?.costPerUnit || 0) * b.quantity;
                          return (
                            <div
                              key={i}
                              className="flex items-center justify-between bg-slate-900 px-3 py-2 rounded-xl border border-slate-800 text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                <span className="text-base">{ing?.icon || '📦'}</span>
                                <div>
                                  <span className="text-white font-bold block">{ing?.name || b.ingredientId}</span>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    Costo: S/ {(ing?.costPerUnit || 0).toFixed(2)} / {ing?.unit}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="text-amber-400 font-mono font-bold">
                                  {b.quantity} {b.unit}
                                </span>
                                <span className="text-slate-300 font-mono font-bold">
                                  S/ {cost.toFixed(2)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBomItem(i)}
                                  className="text-rose-400 hover:text-rose-300 p-1 hover:bg-rose-500/10 rounded transition-colors"
                                  title="Quitar de la receta"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Calculadora en vivo de Costos y Precios */}
                  <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="text-slate-400 block">Costo Comestible (Salón):</span>
                      <div className="font-black text-white text-lg">S/ {newRecipeEdibleCost.toFixed(2)}</div>
                      <span className="text-[10px] text-slate-500">Total con empaques: S/ {newRecipeCost.toFixed(2)}</span>
                    </div>

                    {newProductType === 'final' && (
                      <div className="text-right">
                        <span className="text-amber-300 font-bold block">Precio Sugerido (30% FC):</span>
                        <div className="font-black text-amber-400 text-xl">S/ {newRecipeSuggestedPrice30.toFixed(2)}</div>
                        <span className="text-[10px] text-slate-400 font-mono">Piso Quiebre (45% FC): S/ {newRecipeFloorPrice45.toFixed(2)}</span>
                      </div>
                    )}
                  </div>

                  {/* SECCIÓN BOM VARIABLE: Ranuras de Insumo Variable / A Elección */}
                  {newProductType === 'final' && (
                    <div className="p-4 bg-cyan-950/30 border border-cyan-500/30 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-black text-cyan-300 flex items-center gap-1.5 uppercase tracking-wider">
                            <span>✨</span> Ranuras de Insumo Variable / A Elección (Panes, Helados, Leches, etc.)
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            Configura qué opciones elegirá el mesero al tomar el pedido (ej. Tipo de Pan, Bola de Helado, Sabor de Jarabe).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextIdx = newFlavorSlots.length;
                            const defaultCat = availableIngredientCategories[0]?.id || 'helados';
                            const catConfig = availableIngredientCategories[0] || { label: 'Opción a Elección', defaultQty: 1, defaultUnit: 'und' };
                            const defaultAllowed = defaultCat ? ingredients.filter(i => i.category === defaultCat).map(i => i.id) : [];

                            setNewFlavorSlots(prev => [
                              ...prev,
                              {
                                slotIndex: nextIdx,
                                label: `Opción ${nextIdx + 1} (${catConfig.label || 'Elección'})`,
                                category: defaultCat,
                                quantity: catConfig.defaultQty || 1,
                                unit: (catConfig.defaultUnit as any) || 'und',
                                required: true,
                                allowedIngredientIds: defaultAllowed.length > 0 ? defaultAllowed : undefined
                              }
                            ]);
                          }}
                          className="px-3.5 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-1 shadow transition-all active:scale-95"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ Añadir Opción Variable</span>
                        </button>
                      </div>

                      {newFlavorSlots.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-1">
                          Sin ranuras variables. El producto no preguntará por sabores ni tipos de pan al agregarse al pedido.
                        </p>
                      ) : (
                        <div className="space-y-3 pt-1">
                          {newFlavorSlots.map((slot, sIdx) => {
                            const slotCost = calculateSlotCost(slot);
                            const currentCat = slot.category || 'todas';
                            const categoryIngredients = currentCat === 'todas'
                              ? ingredients
                              : ingredients.filter(i => i.category === currentCat);

                            return (
                              <div key={sIdx} className="bg-slate-900 border border-cyan-500/20 rounded-xl p-3 space-y-2.5 text-xs">
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-1">
                                    <span className="font-bold text-cyan-400 shrink-0">Opción {sIdx + 1}:</span>
                                    <input
                                      type="text"
                                      value={slot.label}
                                      onChange={e => {
                                        const val = e.target.value;
                                        setNewFlavorSlots(prev => prev.map((s, i) => i === sIdx ? { ...s, label: val } : s));
                                      }}
                                      className="bg-slate-950 border border-slate-700 text-white rounded-lg px-2.5 py-1 text-xs font-semibold flex-1 focus:border-cyan-500 focus:outline-none"
                                      placeholder="Ej. Tipo de Pan, Bola 1, Tipo de Leche"
                                    />
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] text-slate-400 shrink-0">Categoría:</span>
                                    <select
                                      value={currentCat}
                                      onChange={e => {
                                        const newCat = e.target.value;
                                        const catConf = availableIngredientCategories.find(c => c.id === newCat);
                                        const allowed = newCat === 'todas'
                                          ? undefined
                                          : ingredients.filter(i => i.category === newCat).map(i => i.id);

                                        setNewFlavorSlots(prev => prev.map((s, i) => {
                                          if (i !== sIdx) return s;
                                          return {
                                            ...s,
                                            category: newCat,
                                            quantity: catConf?.defaultQty || s.quantity,
                                            unit: (catConf?.defaultUnit as any) || s.unit,
                                            label: s.label.startsWith('Opción') ? `Opción ${sIdx + 1} (${catConf?.label || 'Elección'})` : s.label,
                                            allowedIngredientIds: allowed && allowed.length > 0 ? allowed : undefined
                                          };
                                        }));
                                      }}
                                      className="bg-slate-950 border border-slate-700 text-cyan-300 font-bold rounded-lg px-2 py-1 text-xs focus:border-cyan-500 focus:outline-none"
                                    >
                                      {availableIngredientCategories.map(cat => (
                                        <option key={cat.id} value={cat.id}>
                                          {cat.label}
                                        </option>
                                      ))}
                                    </select>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setNewFlavorSlots(prev => prev.filter((_, i) => i !== sIdx).map((s, idx) => ({ ...s, slotIndex: idx })));
                                      }}
                                      className="text-rose-400 hover:text-rose-300 font-bold px-2 py-1 hover:bg-rose-500/10 rounded"
                                      title="Eliminar ranura"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                                  <div className="flex items-center gap-2">
                                    <span className="text-slate-400">Porción descontada:</span>
                                    <input
                                      type="number"
                                      step="any"
                                      value={slot.quantity}
                                      onChange={e => {
                                        const val = parseFloat(e.target.value) || 0;
                                        setNewFlavorSlots(prev => prev.map((s, i) => i === sIdx ? { ...s, quantity: val } : s));
                                      }}
                                      className="w-16 bg-slate-950 border border-slate-700 text-white rounded-lg px-2 py-0.5 text-xs text-center font-bold"
                                    />
                                    <select
                                      value={slot.unit}
                                      onChange={e => {
                                        const u = e.target.value as any;
                                        setNewFlavorSlots(prev => prev.map((s, i) => i === sIdx ? { ...s, unit: u } : s));
                                      }}
                                      className="bg-slate-950 border border-slate-700 text-amber-400 font-mono rounded-lg px-1.5 py-0.5 text-xs font-bold"
                                    >
                                      <option value="und">und</option>
                                      <option value="L">L</option>
                                      <option value="kg">kg</option>
                                      <option value="ml">ml</option>
                                      <option value="g">g</option>
                                    </select>
                                    <span className="text-emerald-400 font-mono font-bold">
                                      ~S/ {slotCost.toFixed(2)} / porción
                                    </span>
                                  </div>

                                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                                    <span className="text-cyan-400 font-bold">
                                      {categoryIngredients.length} insumos elegibles:
                                    </span>
                                    <span className="truncate max-w-[200px] text-slate-300">
                                      {categoryIngredients.map(i => i.name.replace(/^(Helado |Pan )/i, '')).slice(0, 3).join(', ')}
                                      {categoryIngredients.length > 3 ? '...' : ''}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ================= PESTAÑA 2: TOPPINGS & SERVIDO POS ================= */}
              {newRecipeActiveTab === 'options' && newProductType === 'final' && (
                <div className="space-y-4 animate-in fade-in">
                  {/* SECCIÓN 2: Personalizaciones Base & Toppings Maestros */}
                  <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3.5">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                          <span>✨</span> Personalizaciones Base & Toppings Maestros
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          Personalizaciones de preparación (ej. Sin Azúcar) y Toppings con descuento estricto de inventario.
                        </p>
                      </div>
                    </div>

                    {/* 1. Modificadores Base */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                        1. Modificadores Base de Preparación:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { id: 'mod-sin-azucar', label: 'Sin Azúcar', priceDelta: 0, cancelsSugar: true },
                          { id: 'mod-poco-dulce', label: 'Poco Dulce', priceDelta: 0 },
                          { id: 'mod-al-tiempo', label: 'Al Tiempo', priceDelta: 0 },
                          { id: 'mod-con-hielo', label: 'Bien Helado', priceDelta: 0 },
                        ].map(preset => {
                          const alreadyAdded = newQuickModifiers.some(m => m.id === preset.id || m.label.toLowerCase() === preset.label.toLowerCase());
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              disabled={alreadyAdded}
                              onClick={() => {
                                if (!alreadyAdded) {
                                  setNewQuickModifiers(prev => [
                                    ...prev,
                                    {
                                      id: preset.id,
                                      label: preset.label,
                                      priceDelta: preset.priceDelta
                                    }
                                  ]);
                                }
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1 ${
                                alreadyAdded
                                  ? 'bg-slate-800/50 border-slate-800 text-slate-500 cursor-not-allowed'
                                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-500 hover:text-amber-300 active:scale-95'
                              }`}
                            >
                              <span>+</span>
                              <span>{preset.label}</span>
                              {preset.cancelsSugar && <span className="text-[9px] text-cyan-400 font-mono">[Anula azúcar]</span>}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Otra instrucción base (ej. Sin sorbete, Poco hielo, Tibio)..."
                          value={newModBaseLabel}
                          onChange={e => setNewModBaseLabel(e.target.value)}
                          className="flex-1 bg-slate-900 border border-slate-800 text-white rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          disabled={!newModBaseLabel.trim()}
                          onClick={() => {
                            if (newModBaseLabel.trim()) {
                              setNewQuickModifiers(prev => [
                                ...prev,
                                {
                                  id: `mod-custom-${Date.now()}`,
                                  label: newModBaseLabel.trim(),
                                  priceDelta: 0
                                }
                              ]);
                              setNewModBaseLabel('');
                            }
                          }}
                          className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 font-bold rounded-xl text-xs whitespace-nowrap active:scale-95"
                        >
                          + Añadir Base
                        </button>
                      </div>
                    </div>

                    {/* 2. Toppings Maestros */}
                    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">
                          2. Toppings Maestros (Descuentan Inventario por Porción):
                        </span>
                        <span className="text-[10px] text-slate-500">Solo desde Catálogo Maestro</span>
                      </div>

                      {toppingsMaster.length === 0 ? (
                        <div className="p-2 bg-slate-900 rounded-xl text-center text-xs text-slate-400">
                          No hay toppings registrados en el Catálogo Maestro de Toppings.
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                          <div className="flex-1 min-w-0">
                            <SearchableSelect
                              options={toppingOptions}
                              value={newSelectedToppingId}
                              onChange={setNewSelectedToppingId}
                              placeholder="Buscar topping por nombre o porción..."
                              searchPlaceholder="Escribe: leche deslactosada, chantilly, fudge..."
                              isLight={isLight}
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              const tm = toppingsMaster.find(t => t.id === newSelectedToppingId) || toppingsMaster[0];
                              if (tm) {
                                const isExclude = tm.actionType === 'exclude';
                                const displayLabel = isExclude
                                  ? tm.name.toLowerCase().startsWith('sin ')
                                    ? tm.name
                                    : `Sin ${tm.name}`
                                  : `+ ${tm.name}`;
                                const alreadyAdded = newQuickModifiers.some(
                                  m =>
                                    m.toppingMasterId === tm.id ||
                                    m.label.toLowerCase() === displayLabel.toLowerCase()
                                );
                                if (!alreadyAdded) {
                                  setNewQuickModifiers(prev => [
                                    ...prev,
                                    {
                                      id: isExclude ? `mod-exc-${tm.id}` : `mod-top-${tm.id}`,
                                      label: displayLabel,
                                      actionType: isExclude ? 'exclude' : 'add',
                                      priceDelta: tm.defaultPriceDelta || 0,
                                      toppingMasterId: tm.id,
                                      ingredientId: tm.ingredientId,
                                      quantity: isExclude ? 0 : tm.portionQuantity,
                                      unit: tm.portionUnit,
                                      hasVariants: isExclude ? false : tm.hasVariants,
                                      variantCategory: isExclude ? undefined : tm.variantCategory,
                                      allowedIngredientIds: isExclude ? undefined : tm.allowedIngredientIds
                                    }
                                  ]);
                                }
                              }
                            }}
                            className="shrink-0 px-3.5 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap active:scale-95 shadow transition-all flex items-center justify-center gap-1"
                          >
                            <span>+ Añadir Topping</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 3. Lista de Modificadores Asignados */}
                    <div className="space-y-1.5 h-auto pr-1 pt-1 border-t border-slate-800/80">
                      <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                        Modificadores Asignados ({newQuickModifiers.length}):
                      </span>
                      {newQuickModifiers.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-1">
                          No hay modificadores ni toppings asignados a esta receta.
                        </p>
                      ) : (
                        newQuickModifiers.map((mod, idx) => {
                          const masterTop = mod.toppingMasterId ? toppingsMaster.find(t => t.id === mod.toppingMasterId) : undefined;
                          const isExcludeMod = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';
                          const isSinAzucar =
                            !isExcludeMod &&
                            (mod.id === 'mod-sin-azucar' ||
                              mod.label.toLowerCase().includes('sin azucar') ||
                              mod.label.toLowerCase().includes('sin azúcar'));
                          const linkedIng = (mod.ingredientId || masterTop?.ingredientId)
                            ? ingredients.find(i => i.id === (mod.ingredientId || masterTop?.ingredientId))
                            : undefined;
                          const hasPortion = !isExcludeMod && Boolean(mod.quantity && mod.quantity > 0);
                          const catObj = mod.variantCategory ? ingredientCategories.find(c => c.id === mod.variantCategory) : undefined;

                          return (
                            <div
                              key={mod.id || idx}
                              className="flex items-center justify-between bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800 text-xs"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-white">{mod.label}</span>
                                {isExcludeMod && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30">
                                    🚫 Excluye {linkedIng?.name || 'insumo'} del Kárdex FIFO
                                  </span>
                                )}
                                {isSinAzucar && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-400 font-bold border border-cyan-500/30">
                                    🚫 Anula consumo de azúcar en almacén
                                  </span>
                                )}
                                {mod.hasVariants && !isExcludeMod ? (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30 font-mono">
                                    ✨ Selección en POS: {mod.quantity} {mod.unit} ({catObj ? `${catObj.icon || '🏷️'} ${catObj.name}` : mod.variantCategory || 'Sabor a elección'})
                                  </span>
                                ) : hasPortion ? (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 font-mono">
                                    📦 Descuenta: {mod.quantity} {mod.unit || linkedIng?.unit} de {linkedIng?.name || 'almacén'}
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span className="font-mono text-emerald-400 font-bold">
                                  {mod.priceDelta > 0 ? `+ S/ ${mod.priceDelta.toFixed(2)}` : 'S/ 0.00'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setNewQuickModifiers(prev => prev.filter((_, i) => i !== idx))}
                                  className="text-rose-400 hover:text-rose-300 font-bold px-1"
                                  title="Quitar modificador"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* SECCIÓN 3: Presentaciones / Formas de Servido */}
                  <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5 uppercase tracking-wider">
                          <span>🍽️</span>
                          <span>Presentación & Formas de Servido (Opcional)</span>
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          Define opciones de presentación (ej. "En Plato", "Para Llevar en Caja Kraft", "Vaso Vidrio"). Si no aplica, déjalo vacío.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const newId = `srv-${Date.now()}`;
                          setNewServingOptions(prev => [
                            ...prev,
                            {
                              id: newId,
                              name: '',
                              priceDelta: 0
                            }
                          ]);
                        }}
                        className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[3]" />
                        <span>+ Añadir Opción</span>
                      </button>
                    </div>

                    {newServingOptions.length === 0 ? (
                      <p className="text-[11px] text-slate-500 italic py-1">
                        Sin opciones de presentación. En el POS se cobrará directamente sin preguntar cómo servirlo.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {newServingOptions.map((srv, srvIdx) => {
                          const currentDisposables = (srv.disposables && srv.disposables.length > 0)
                            ? srv.disposables
                            : srv.ingredientId
                            ? [{ ingredientId: srv.ingredientId, quantity: 1 }]
                            : [];

                          return (
                            <div key={srv.id || srvIdx} className="p-3 bg-slate-900 border border-slate-800 rounded-2xl space-y-2.5 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="flex-1 min-w-[200px]">
                                  <input
                                    type="text"
                                    required
                                    placeholder="Nombre: Ej. Para Llevar Completo / En Plato Salón / En Copa"
                                    value={srv.name}
                                    onChange={e => {
                                      const val = e.target.value;
                                      setNewServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, name: val } : s));
                                    }}
                                    className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[11px] text-slate-400 font-bold">Recargo:</span>
                                  <input
                                    type="number"
                                    step="any"
                                    placeholder="+ S/ 0.00"
                                    value={srv.priceDelta || 0}
                                    onChange={e => {
                                      const val = parseFloat(e.target.value) || 0;
                                      setNewServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, priceDelta: val } : s));
                                    }}
                                    className="w-20 bg-slate-950 border border-slate-700 text-emerald-400 font-mono font-bold rounded-xl px-2 py-1.5 text-xs text-right focus:outline-none"
                                  />
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setNewServingOptions(prev => prev.filter((_, i) => i !== srvIdx))}
                                  className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl font-bold shrink-0"
                                  title="Eliminar presentación"
                                >
                                  ✕
                                </button>
                              </div>

                              <div className="p-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-bold text-cyan-300 flex items-center gap-1">
                                    <span>📦</span>
                                    <span>Descartables a descontar en esta presentación ({currentDisposables.length}):</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const defaultId = disposableIngredients[0]?.id || '';
                                      const next = [...currentDisposables, { ingredientId: defaultId, quantity: 1 }];
                                      setNewServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                    }}
                                    className="px-2 py-0.5 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all"
                                  >
                                    <Plus className="w-3 h-3 stroke-[3]" />
                                    <span>+ Agregar Descartable</span>
                                  </button>
                                </div>

                                {currentDisposables.length === 0 ? (
                                  <p className="text-[10px] text-slate-500 italic">
                                    🍽️ Vajilla reutilizable (no descuenta descartables del almacén).
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {currentDisposables.map((disp, dIdx) => (
                                      <div key={dIdx} className="flex items-center gap-2 text-xs">
                                        <select
                                          value={disp.ingredientId}
                                          onChange={e => {
                                            const newId = e.target.value;
                                            const next = currentDisposables.map((d, idx) => idx === dIdx ? { ...d, ingredientId: newId } : d);
                                            setNewServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                          }}
                                          className="flex-1 min-w-0 bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none"
                                        >
                                          {disposableIngredients.map(ing => (
                                            <option key={ing.id} value={ing.id}>
                                              {ing.name} (Stock: {ing.stock.toFixed(0)} {ing.unit})
                                            </option>
                                          ))}
                                        </select>

                                        <div className="flex items-center gap-1 shrink-0">
                                          <input
                                            type="number"
                                            step="1"
                                            min="1"
                                            value={disp.quantity}
                                            onChange={e => {
                                              const qty = parseFloat(e.target.value) || 1;
                                              const next = currentDisposables.map((d, idx) => idx === dIdx ? { ...d, quantity: qty } : d);
                                              setNewServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                            }}
                                            className="w-14 bg-slate-900 border border-slate-700 text-white font-mono font-bold rounded-lg px-2 py-1 text-xs text-center focus:outline-none"
                                          />
                                          <span className="text-[10px] text-slate-400 font-mono">und</span>
                                        </div>

                                        <button
                                          type="button"
                                          onClick={() => {
                                            const next = currentDisposables.filter((_, idx) => idx !== dIdx);
                                            setNewServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                          }}
                                          className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded font-bold shrink-0"
                                          title="Quitar descartable"
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Botones de Acción al pie del Modal */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowNewRecipeModal(false)}
                  className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs transition-colors"
                >
                  Cancelar
                </button>

                <div className="flex items-center gap-2">
                  {newProductType === 'final' && newRecipeActiveTab === 'bom' && (
                    <button
                      type="button"
                      onClick={() => setNewRecipeActiveTab('options')}
                      className="px-4 py-3 bg-cyan-600/30 hover:bg-cyan-600/40 text-cyan-300 border border-cyan-500/40 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all active:scale-95"
                    >
                      <span>Siguiente: Configurar Opciones POS</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {newProductType === 'final' && newRecipeActiveTab === 'options' && (
                    <button
                      type="button"
                      onClick={() => setNewRecipeActiveTab('bom')}
                      className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Volver a Insumos BOM</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={!newProductName.trim() || (newBomItems.length === 0 && newFlavorSlots.length === 0)}
                    className="px-6 py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/25 active:scale-95 transition-all flex items-center gap-1.5"
                  >
                    <span>Guardar & Publicar Receta</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL DE EDICIÓN DE RECETA EXISTENTE ================= */}
      {showEditModal && selectedProduct && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-5">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-7 max-w-5xl w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 max-h-[92vh] overflow-y-auto">
            {/* Cabecera del Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500/15 text-amber-400 rounded-2xl">
                  <Edit3 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-black text-xl text-white">
                    Editar Receta: {selectedProduct.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Modifica la composición de insumos (BOM), costos y opciones de servicio en POS
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="w-9 h-9 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center font-bold transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Selector de Pestañas */}
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => setEditRecipeActiveTab('bom')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                  editRecipeActiveTab === 'bom'
                    ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <ClipboardList className="w-4 h-4" />
                <span>1. Ficha del Plato & Insumos (BOM)</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                    editRecipeActiveTab === 'bom' ? 'bg-slate-950 text-amber-300' : 'bg-slate-900 text-slate-400'
                  }`}
                >
                  {editBomItems.length + editFlavorSlots.length}
                </span>
              </button>

              {selectedProduct.recipeType !== 'base' && (
                <button
                  type="button"
                  onClick={() => setEditRecipeActiveTab('options')}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                    editRecipeActiveTab === 'options'
                      ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>2. Toppings & Servido (POS)</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                      editRecipeActiveTab === 'options' ? 'bg-slate-950 text-cyan-300' : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    {editQuickModifiers.length + editServingOptions.length}
                  </span>
                </button>
              )}
            </div>

            <form onSubmit={handleSaveEditedRecipe} className="space-y-4">
              {/* ================= PESTAÑA 1: FICHA & BOM ================= */}
              {editRecipeActiveTab === 'bom' && (
                <div className="space-y-4 animate-in fade-in">
                  {/* Datos del Plato */}
                  <div className="p-4 bg-slate-950/70 rounded-2xl border border-slate-800/90 space-y-3">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                      Datos Generales de Carta:
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="min-w-0">
                        <label className="block text-xs font-bold text-slate-300 mb-1">Nombre Completo (Carta / Clientes) *</label>
                        <input
                          type="text"
                          required
                          value={editProductName}
                          onChange={e => setEditProductName(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-xs font-bold text-amber-400 mb-1 flex items-center justify-between">
                          <span>Nombre Corto (Comanda / KDS)</span>
                          <span className="text-[10px] text-slate-400 font-normal">Para barra (&lt; 3 min)</span>
                        </label>
                        <input
                          type="text"
                          placeholder="Ej. Mixto Caliente"
                          value={editProductShortName}
                          onChange={e => setEditProductShortName(e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/50 text-amber-200 rounded-xl p-2.5 text-xs font-bold focus:outline-none placeholder-amber-400/30"
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-xs font-bold text-slate-300 mb-1">Precio Carta (S/)</label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={editProductPrice}
                          onChange={e => setEditProductPrice(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="min-w-0 flex flex-col justify-end">
                        <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between text-xs">
                          <span className="text-slate-400 font-medium">SKU Operativo:</span>
                          <span className="font-mono font-bold text-amber-400">{selectedProduct.sku}</span>
                        </div>
                      </div>
                    </div>

                    {/* Paso Rápido de Barra para KDS */}
                    <div className="space-y-1">
                      <label className={`block text-xs font-bold flex items-center justify-between ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                        <span>⚡ Paso Rápido de Barra (KDS - Opcional)</span>
                        <span className="text-[10px] text-slate-400 font-normal">Aparece en la comanda del operario</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Ej. Licuar 35s con 4 cubos de hielo, servir frío"
                        value={editProductPrepNote}
                        onChange={e => setEditProductPrepNote(e.target.value)}
                        className={`w-full rounded-xl p-2.5 text-xs font-medium border focus:outline-none focus:border-amber-500 ${
                          isLight ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400' : 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-500'
                        }`}
                      />
                    </div>

                    {/* Notas de Preparación */}
                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-slate-300 flex items-center justify-between">
                        <span>Notas de Preparación / Descripción de Carta (Opcional)</span>
                        <span className="text-[10px] text-slate-400 font-normal">Instrucciones para barra o detalle en carta</span>
                      </label>
                      <textarea
                        rows={2}
                        placeholder="Ej: Licuar a velocidad media. Servir con sorbete de papel y rodaja de limón..."
                        value={editProductDescription}
                        onChange={e => setEditProductDescription(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-medium focus:outline-none focus:border-amber-500 resize-none"
                      />
                    </div>
                  </div>

                  {/* Composición de Insumos BOM (PRIMERO) */}
                  <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="text-xs font-black text-amber-300 uppercase tracking-wider block">
                          Composición de Insumos & Descartables (BOM) — Búsqueda Inteligente
                        </label>
                        <p className="text-[11px] text-slate-400">
                          Insumos alimenticios base y descartables fijos vinculados a esta receta.
                        </p>
                      </div>
                      <span className="text-xs font-bold text-slate-400 font-mono">
                        {editBomItems.length} componentes
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      <div className="flex-1 min-w-0">
                        <SearchableSelect
                          options={ingredientOptions}
                          value={editTempIngId}
                          onChange={setEditTempIngId}
                          placeholder="Escribe para buscar insumo o subreceta..."
                          searchPlaceholder="Buscar: fresa, leche, cmc, base..."
                          isLight={isLight}
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          step="any"
                          placeholder="Cant."
                          value={editTempQty}
                          onChange={e => setEditTempQty(e.target.value)}
                          className="w-24 bg-slate-900 border border-slate-700 text-white font-bold rounded-xl p-2 text-xs focus:outline-none text-center"
                        />

                        <button
                          type="button"
                          onClick={handleAddEditBomItem}
                          className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap active:scale-95 shadow transition-all flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5 stroke-[3]" />
                          <span>Añadir</span>
                        </button>
                      </div>
                    </div>

                    {/* Lista de Insumos en la Edición */}
                    {editBomItems.length === 0 ? (
                      <div className="p-4 bg-slate-900/60 rounded-xl text-center text-xs text-slate-500 italic border border-slate-800">
                        No hay insumos en esta receta aún.
                      </div>
                    ) : (
                      <div className="space-y-1.5 mt-2 max-h-60 overflow-y-auto pr-1">
                        {editBomItems.map((b, i) => {
                          const ing = ingredients.find(ing => ing.id === b.ingredientId);
                          const cost = (ing?.costPerUnit || 0) * b.quantity;
                          return (
                            <div
                              key={i}
                              className="flex items-center justify-between bg-slate-900 px-3 py-2 rounded-xl border border-slate-800 text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                <span className="text-base">{ing?.icon || '📦'}</span>
                                <div>
                                  <span className="text-white font-bold block">{ing?.name || b.ingredientId}</span>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    Costo: S/ {(ing?.costPerUnit || 0).toFixed(2)} / {ing?.unit}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="text-amber-400 font-mono font-bold">
                                  {b.quantity} {b.unit}
                                </span>
                                <span className="text-slate-300 font-mono font-bold">
                                  S/ {cost.toFixed(2)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveEditBomItem(i)}
                                  className="text-rose-400 hover:text-rose-300 p-1 hover:bg-rose-500/10 rounded transition-colors"
                                  title="Quitar de la receta"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Métricas Recalculadas en la Edición */}
                  {(() => {
                    const editedEdibleItems = editBomItems.filter(b => {
                      const ing = ingredients.find(i => i.id === b.ingredientId);
                      return !b.isDisposable && ing?.itemType !== 'descartable';
                    });
                    const editSlotsCost = calculateSlotsCost(editFlavorSlots);
                    const editedEdibleCost = calculateBomCost(editedEdibleItems) + editSlotsCost;
                    const editedCost = calculateBomCost(editBomItems) + editSlotsCost;
                    const editedSuggested30 = editedEdibleCost > 0 ? Number((editedEdibleCost / 0.30).toFixed(2)) : 0;
                    const editedFloor45 = editedEdibleCost > 0 ? Number((editedEdibleCost / 0.45).toFixed(2)) : 0;
                    const editedPriceNum = parseFloat(editProductPrice) || 0;
                    const editedFc = editedPriceNum > 0 ? Number(((editedEdibleCost / editedPriceNum) * 100).toFixed(1)) : 0;

                    return (
                      <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <span className="text-slate-400 block">Costo Comestible (Salón):</span>
                          <div className="font-black text-white text-lg">S/ {editedEdibleCost.toFixed(2)}</div>
                          <span className="text-[10px] text-slate-500">Total Llevar: S/ {editedCost.toFixed(2)}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Food Cost Salón:</span>
                          <div className={`font-black text-lg ${editedFc <= 30 ? 'text-emerald-400' : editedFc <= 45 ? 'text-amber-400' : 'text-rose-400'}`}>
                            {editedFc}%
                          </div>
                          <span className="text-[10px] text-slate-500">Meta: ≤30%</span>
                        </div>
                        <div className="text-right">
                          <span className="text-amber-300 font-bold block">Precio Sugerido (30% FC):</span>
                          <div className="font-black text-amber-400 text-xl">S/ {editedSuggested30.toFixed(2)}</div>
                          <span className="text-[10px] text-slate-400 font-mono">Piso 45%: S/ {editedFloor45.toFixed(2)}</span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* SECCIÓN BOM VARIABLE: Ranuras de Insumo Variable / A Elección */}
                  {selectedProduct.recipeType !== 'base' && (
                    <div className="p-4 bg-cyan-950/30 border border-cyan-500/30 rounded-2xl space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-black text-cyan-300 flex items-center gap-1.5 uppercase tracking-wider">
                            <span>✨</span> Ranuras de Insumo Variable / A Elección (Panes, Helados, Leches, etc.)
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            Configura qué opciones elegirá el mesero al tomar el pedido (ej. Tipo de Pan, Bola de Helado, Sabor de Jarabe).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextIdx = editFlavorSlots.length;
                            const defaultCat = availableIngredientCategories[0]?.id || 'helados';
                            const catConfig = availableIngredientCategories[0] || { label: 'Opción a Elección', defaultQty: 1, defaultUnit: 'und' };
                            const defaultAllowed = defaultCat ? ingredients.filter(i => i.category === defaultCat).map(i => i.id) : [];

                            setEditFlavorSlots(prev => [
                              ...prev,
                              {
                                slotIndex: nextIdx,
                                label: `Opción ${nextIdx + 1} (${catConfig.label || 'Elección'})`,
                                category: defaultCat,
                                quantity: catConfig.defaultQty || 1,
                                unit: (catConfig.defaultUnit as any) || 'und',
                                required: true,
                                allowedIngredientIds: defaultAllowed.length > 0 ? defaultAllowed : undefined
                              }
                            ]);
                          }}
                          className="px-3.5 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-1 shadow transition-all active:scale-95"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ Añadir Opción Variable</span>
                        </button>
                      </div>

                      {editFlavorSlots.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-1">
                          Sin ranuras variables. El producto no preguntará por sabores ni panes al tomar pedido.
                        </p>
                      ) : (
                        <div className="space-y-3 pt-1">
                          {editFlavorSlots.map((slot, sIdx) => {
                            const slotCost = calculateSlotCost(slot);
                            const currentCat = slot.category || 'todas';
                            const categoryIngredients = currentCat === 'todas'
                              ? ingredients
                              : ingredients.filter(i => i.category === currentCat);

                            return (
                              <div key={sIdx} className="bg-slate-900 border border-cyan-500/20 rounded-xl p-3 space-y-2.5 text-xs">
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-1">
                                    <span className="font-bold text-cyan-400 shrink-0">Opción {sIdx + 1}:</span>
                                    <input
                                      type="text"
                                      value={slot.label}
                                      onChange={e => {
                                        const val = e.target.value;
                                        setEditFlavorSlots(prev => prev.map((s, i) => i === sIdx ? { ...s, label: val } : s));
                                      }}
                                      className="bg-slate-950 border border-slate-700 text-white rounded-lg px-2.5 py-1 text-xs font-semibold flex-1 focus:border-cyan-500 focus:outline-none"
                                      placeholder="Ej. Tipo de Pan, Bola 1, Tipo de Leche"
                                    />
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] text-slate-400 shrink-0">Categoría:</span>
                                    <select
                                      value={currentCat}
                                      onChange={e => {
                                        const newCat = e.target.value;
                                        const catConf = availableIngredientCategories.find(c => c.id === newCat);
                                        const allowed = newCat === 'todas'
                                          ? undefined
                                          : ingredients.filter(i => i.category === newCat).map(i => i.id);

                                        setEditFlavorSlots(prev => prev.map((s, i) => {
                                          if (i !== sIdx) return s;
                                          return {
                                            ...s,
                                            category: newCat,
                                            quantity: catConf?.defaultQty || s.quantity,
                                            unit: (catConf?.defaultUnit as any) || s.unit,
                                            label: s.label.startsWith('Opción') ? `Opción ${sIdx + 1} (${catConf?.label || 'Elección'})` : s.label,
                                            allowedIngredientIds: allowed && allowed.length > 0 ? allowed : undefined
                                          };
                                        }));
                                      }}
                                      className="bg-slate-950 border border-slate-700 text-cyan-300 font-bold rounded-lg px-2 py-1 text-xs focus:border-cyan-500 focus:outline-none"
                                    >
                                      {availableIngredientCategories.map(cat => (
                                        <option key={cat.id} value={cat.id}>
                                          {cat.label}
                                        </option>
                                      ))}
                                    </select>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditFlavorSlots(prev => prev.filter((_, i) => i !== sIdx).map((s, idx) => ({ ...s, slotIndex: idx })));
                                      }}
                                      className="text-rose-400 hover:text-rose-300 font-bold px-2 py-1 hover:bg-rose-500/10 rounded"
                                      title="Eliminar ranura"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                                  <div className="flex items-center gap-2">
                                    <span className="text-slate-400">Porción descontada:</span>
                                    <input
                                      type="number"
                                      step="any"
                                      value={slot.quantity}
                                      onChange={e => {
                                        const val = parseFloat(e.target.value) || 0;
                                        setEditFlavorSlots(prev => prev.map((s, i) => i === sIdx ? { ...s, quantity: val } : s));
                                      }}
                                      className="w-16 bg-slate-950 border border-slate-700 text-white rounded-lg px-2 py-0.5 text-xs text-center font-bold"
                                    />
                                    <select
                                      value={slot.unit}
                                      onChange={e => {
                                        const u = e.target.value as any;
                                        setEditFlavorSlots(prev => prev.map((s, i) => i === sIdx ? { ...s, unit: u } : s));
                                      }}
                                      className="bg-slate-950 border border-slate-700 text-amber-400 font-mono rounded-lg px-1.5 py-0.5 text-xs font-bold"
                                    >
                                      <option value="und">und</option>
                                      <option value="L">L</option>
                                      <option value="kg">kg</option>
                                      <option value="ml">ml</option>
                                      <option value="g">g</option>
                                    </select>
                                    <span className="text-emerald-400 font-mono font-bold">
                                      ~S/ {slotCost.toFixed(2)} / porción
                                    </span>
                                  </div>

                                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                                    <span className="text-cyan-400 font-bold">
                                      {categoryIngredients.length} insumos elegibles:
                                    </span>
                                    <span className="truncate max-w-[200px] text-slate-300">
                                      {categoryIngredients.map(i => i.name.replace(/^(Helado |Pan )/i, '')).slice(0, 3).join(', ')}
                                      {categoryIngredients.length > 3 ? '...' : ''}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ================= PESTAÑA 2: TOPPINGS & SERVIDO POS ================= */}
              {editRecipeActiveTab === 'options' && selectedProduct.recipeType !== 'base' && (
                <div className="space-y-4 animate-in fade-in">
                  {/* SECCIÓN 2: Personalizaciones Base & Toppings Maestros */}
                  <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3.5">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                          <span>✨</span> Personalizaciones Base & Toppings Maestros
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          Personalizaciones de preparación (ej. Sin Azúcar) y Toppings con descuento estricto de inventario.
                        </p>
                      </div>
                    </div>

                    {/* 1. Modificadores Base */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                        1. Modificadores Base de Preparación:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { id: 'mod-sin-azucar', label: 'Sin Azúcar', priceDelta: 0, cancelsSugar: true },
                          { id: 'mod-poco-dulce', label: 'Poco Dulce', priceDelta: 0 },
                          { id: 'mod-al-tiempo', label: 'Al Tiempo', priceDelta: 0 },
                          { id: 'mod-con-hielo', label: 'Bien Helado', priceDelta: 0 },
                        ].map(preset => {
                          const alreadyAdded = editQuickModifiers.some(m => m.id === preset.id || m.label.toLowerCase() === preset.label.toLowerCase());
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              disabled={alreadyAdded}
                              onClick={() => {
                                if (!alreadyAdded) {
                                  setEditQuickModifiers(prev => [
                                    ...prev,
                                    {
                                      id: preset.id,
                                      label: preset.label,
                                      priceDelta: preset.priceDelta
                                    }
                                  ]);
                                }
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1 ${
                                alreadyAdded
                                  ? 'bg-slate-800/50 border-slate-800 text-slate-500 cursor-not-allowed'
                                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-500 hover:text-amber-300 active:scale-95'
                              }`}
                            >
                              <span>+</span>
                              <span>{preset.label}</span>
                              {preset.cancelsSugar && <span className="text-[9px] text-cyan-400 font-mono">[Anula azúcar]</span>}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Otra instrucción base (ej. Sin sorbete, Poco hielo, Tibio)..."
                          value={newModLabel}
                          onChange={e => setNewModLabel(e.target.value)}
                          className="flex-1 bg-slate-900 border border-slate-800 text-white rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          disabled={!newModLabel.trim()}
                          onClick={() => {
                            if (newModLabel.trim()) {
                              setEditQuickModifiers(prev => [
                                ...prev,
                                {
                                  id: `mod-custom-${Date.now()}`,
                                  label: newModLabel.trim(),
                                  priceDelta: 0
                                }
                              ]);
                              setNewModLabel('');
                            }
                          }}
                          className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 font-bold rounded-xl text-xs whitespace-nowrap active:scale-95"
                        >
                          + Añadir Base
                        </button>
                      </div>
                    </div>

                    {/* 2. Toppings Maestros */}
                    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">
                          2. Toppings Maestros (Descuentan Inventario por Porción):
                        </span>
                        <span className="text-[10px] text-slate-500">Solo desde Catálogo Maestro</span>
                      </div>

                      {toppingsMaster.length === 0 ? (
                        <div className="p-2 bg-slate-900 rounded-xl text-center text-xs text-slate-400">
                          No hay toppings registrados en el Catálogo Maestro de Toppings.
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                          <div className="flex-1 min-w-0">
                            <SearchableSelect
                              options={toppingOptions}
                              value={selectedToppingId}
                              onChange={setSelectedToppingId}
                              placeholder="Buscar topping por nombre o porción..."
                              searchPlaceholder="Escribe: leche deslactosada, chantilly, fudge..."
                              isLight={isLight}
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              const tm = toppingsMaster.find(t => t.id === selectedToppingId) || toppingsMaster[0];
                              if (tm) {
                                const isExclude = tm.actionType === 'exclude';
                                const displayLabel = isExclude
                                  ? tm.name.toLowerCase().startsWith('sin ')
                                    ? tm.name
                                    : `Sin ${tm.name}`
                                  : `+ ${tm.name}`;
                                const alreadyAdded = editQuickModifiers.some(
                                  m =>
                                    m.toppingMasterId === tm.id ||
                                    m.label.toLowerCase() === displayLabel.toLowerCase()
                                );
                                if (!alreadyAdded) {
                                  setEditQuickModifiers(prev => [
                                    ...prev,
                                    {
                                      id: isExclude ? `mod-exc-${tm.id}` : `mod-top-${tm.id}`,
                                      label: displayLabel,
                                      actionType: isExclude ? 'exclude' : 'add',
                                      priceDelta: tm.defaultPriceDelta || 0,
                                      toppingMasterId: tm.id,
                                      ingredientId: tm.ingredientId,
                                      quantity: isExclude ? 0 : tm.portionQuantity,
                                      unit: tm.portionUnit,
                                      hasVariants: isExclude ? false : tm.hasVariants,
                                      variantCategory: isExclude ? undefined : tm.variantCategory,
                                      allowedIngredientIds: isExclude ? undefined : tm.allowedIngredientIds
                                    }
                                  ]);
                                }
                              }
                            }}
                            className="shrink-0 px-3.5 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap active:scale-95 shadow transition-all flex items-center justify-center gap-1"
                          >
                            <span>+ Añadir Topping</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 3. Lista de Modificadores Asignados */}
                    <div className="space-y-1.5 h-auto pr-1 pt-1 border-t border-slate-800/80">
                      <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                        Modificadores Asignados ({editQuickModifiers.length}):
                      </span>
                      {editQuickModifiers.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-1">
                          No hay modificadores ni toppings asignados a esta receta.
                        </p>
                      ) : (
                        editQuickModifiers.map((mod, idx) => {
                          const masterTop = mod.toppingMasterId ? toppingsMaster.find(t => t.id === mod.toppingMasterId) : undefined;
                          const isExcludeMod = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';
                          const isSinAzucar =
                            !isExcludeMod &&
                            (mod.id === 'mod-sin-azucar' ||
                              mod.label.toLowerCase().includes('sin azucar') ||
                              mod.label.toLowerCase().includes('sin azúcar'));
                          const linkedIng = (mod.ingredientId || masterTop?.ingredientId)
                            ? ingredients.find(i => i.id === (mod.ingredientId || masterTop?.ingredientId))
                            : undefined;
                          const hasPortion = !isExcludeMod && Boolean(mod.quantity && mod.quantity > 0);
                          const catObj = mod.variantCategory ? ingredientCategories.find(c => c.id === mod.variantCategory) : undefined;

                          return (
                            <div
                              key={mod.id || idx}
                              className="flex items-center justify-between bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800 text-xs"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-white">{mod.label}</span>
                                {isExcludeMod && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30">
                                    🚫 Excluye {linkedIng?.name || 'insumo'} del Kárdex FIFO
                                  </span>
                                )}
                                {isSinAzucar && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-400 font-bold border border-cyan-500/30">
                                    🚫 Anula consumo de azúcar en almacén
                                  </span>
                                )}
                                {mod.hasVariants && !isExcludeMod ? (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30 font-mono">
                                    ✨ Selección en POS: {mod.quantity} {mod.unit} ({catObj ? `${catObj.icon || '🏷️'} ${catObj.name}` : mod.variantCategory || 'Sabor a elección'})
                                  </span>
                                ) : hasPortion ? (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 font-mono">
                                    📦 Descuenta: {mod.quantity} {mod.unit || linkedIng?.unit} de {linkedIng?.name || 'almacén'}
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span className="font-mono text-emerald-400 font-bold">
                                  {mod.priceDelta > 0 ? `+ S/ ${mod.priceDelta.toFixed(2)}` : 'S/ 0.00'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setEditQuickModifiers(prev => prev.filter((_, i) => i !== idx))}
                                  className="text-rose-400 hover:text-rose-300 font-bold px-1"
                                  title="Quitar modificador"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* SECCIÓN 3: Presentaciones / Formas de Servido */}
                  <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5 uppercase tracking-wider">
                          <span>🍽️</span>
                          <span>Presentación & Formas de Servido (Opcional)</span>
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          Define opciones de presentación (ej. "En Plato", "Para Llevar en Caja Kraft", "Vaso Vidrio"). Si no aplica, déjalo vacío.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const newId = `srv-${Date.now()}`;
                          setEditServingOptions(prev => [
                            ...prev,
                            {
                              id: newId,
                              name: '',
                              priceDelta: 0
                            }
                          ]);
                        }}
                        className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[3]" />
                        <span>+ Añadir Opción</span>
                      </button>
                    </div>

                    {editServingOptions.length === 0 ? (
                      <p className="text-[11px] text-slate-500 italic py-1">
                        Sin opciones de presentación. En el POS se cobrará directamente sin preguntar cómo servirlo.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {editServingOptions.map((srv, srvIdx) => {
                          const currentDisposables = (srv.disposables && srv.disposables.length > 0)
                            ? srv.disposables
                            : srv.ingredientId
                            ? [{ ingredientId: srv.ingredientId, quantity: 1 }]
                            : [];

                          return (
                            <div key={srv.id || srvIdx} className="p-3 bg-slate-900 border border-slate-800 rounded-2xl space-y-2.5 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="flex-1 min-w-[200px]">
                                  <input
                                    type="text"
                                    required
                                    placeholder="Nombre: Ej. Para Llevar Completo / En Plato Salón / En Copa"
                                    value={srv.name}
                                    onChange={e => {
                                      const val = e.target.value;
                                      setEditServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, name: val } : s));
                                    }}
                                    className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[11px] text-slate-400 font-bold">Recargo:</span>
                                  <input
                                    type="number"
                                    step="any"
                                    placeholder="+ S/ 0.00"
                                    value={srv.priceDelta || 0}
                                    onChange={e => {
                                      const val = parseFloat(e.target.value) || 0;
                                      setEditServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, priceDelta: val } : s));
                                    }}
                                    className="w-20 bg-slate-950 border border-slate-700 text-emerald-400 font-mono font-bold rounded-xl px-2 py-1.5 text-xs text-right focus:outline-none"
                                  />
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setEditServingOptions(prev => prev.filter((_, i) => i !== srvIdx))}
                                  className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl font-bold shrink-0"
                                  title="Eliminar presentación"
                                >
                                  ✕
                                </button>
                              </div>

                              <div className="p-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-bold text-cyan-300 flex items-center gap-1">
                                    <span>📦</span>
                                    <span>Descartables a descontar en esta presentación ({currentDisposables.length}):</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const defaultId = disposableIngredients[0]?.id || '';
                                      const next = [...currentDisposables, { ingredientId: defaultId, quantity: 1 }];
                                      setEditServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                    }}
                                    className="px-2 py-0.5 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all"
                                  >
                                    <Plus className="w-3 h-3 stroke-[3]" />
                                    <span>+ Agregar Descartable</span>
                                  </button>
                                </div>

                                {currentDisposables.length === 0 ? (
                                  <p className="text-[10px] text-slate-500 italic">
                                    🍽️ Vajilla reutilizable (no descuenta descartables del almacén).
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {currentDisposables.map((disp, dIdx) => (
                                      <div key={dIdx} className="flex items-center gap-2 text-xs">
                                        <select
                                          value={disp.ingredientId}
                                          onChange={e => {
                                            const newId = e.target.value;
                                            const next = currentDisposables.map((d, idx) => idx === dIdx ? { ...d, ingredientId: newId } : d);
                                            setEditServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                          }}
                                          className="flex-1 min-w-0 bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none"
                                        >
                                          {disposableIngredients.map(ing => (
                                            <option key={ing.id} value={ing.id}>
                                              {ing.name} (Stock: {ing.stock.toFixed(0)} {ing.unit})
                                            </option>
                                          ))}
                                        </select>

                                        <div className="flex items-center gap-1 shrink-0">
                                          <input
                                            type="number"
                                            step="1"
                                            min="1"
                                            value={disp.quantity}
                                            onChange={e => {
                                              const qty = parseFloat(e.target.value) || 1;
                                              const next = currentDisposables.map((d, idx) => idx === dIdx ? { ...d, quantity: qty } : d);
                                              setEditServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                            }}
                                            className="w-14 bg-slate-900 border border-slate-700 text-white font-mono font-bold rounded-lg px-2 py-1 text-xs text-center focus:outline-none"
                                          />
                                          <span className="text-[10px] text-slate-400 font-mono">und</span>
                                        </div>

                                        <button
                                          type="button"
                                          onClick={() => {
                                            const next = currentDisposables.filter((_, idx) => idx !== dIdx);
                                            setEditServingOptions(prev => prev.map((s, i) => i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s));
                                          }}
                                          className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded font-bold shrink-0"
                                          title="Quitar descartable"
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Botones de Acción al pie del Modal */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs transition-colors"
                >
                  Cancelar
                </button>

                <div className="flex items-center gap-2">
                  {selectedProduct.recipeType !== 'base' && editRecipeActiveTab === 'bom' && (
                    <button
                      type="button"
                      onClick={() => setEditRecipeActiveTab('options')}
                      className="px-4 py-3 bg-cyan-600/30 hover:bg-cyan-600/40 text-cyan-300 border border-cyan-500/40 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all active:scale-95"
                    >
                      <span>Siguiente: Configurar Opciones POS</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {selectedProduct.recipeType !== 'base' && editRecipeActiveTab === 'options' && (
                    <button
                      type="button"
                      onClick={() => setEditRecipeActiveTab('bom')}
                      className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Volver a Insumos BOM</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={!editProductName.trim() || (editBomItems.length === 0 && editFlavorSlots.length === 0)}
                    className="px-6 py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/25 active:scale-95 transition-all flex items-center gap-1.5"
                  >
                    <span>Actualizar Receta</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
