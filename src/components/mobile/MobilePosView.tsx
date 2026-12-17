import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Plus,
  Minus,
  Trash2,
  CreditCard,
  Banknote,
  QrCode,
  User,
  Coffee,
  Send,
  Package,
  Sparkles,
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  X,
  Link2,
  Unlink,
  Search,
  Printer,
  ArrowRightLeft,
  Power,
  Layers
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useApp } from '../../context/AppContext';
import type {
  Product,
  QuickModifier,
  OrderItem,
  OrderItemModifier,
  Combo,
  BomItem,
  SelectedFlavorSlot,
  SelectedServing,
  Order
} from '../../types';
import {
  PosCheckoutModal,
  PosVoidModal,
  PosTransferModal,
  PosTicketModal
} from '../PosOperationalModals';
import {
  fetchPosFiscalConfigApi,
  emitBillingDocumentApi,
  socket,
  type PosFiscalConfigDto,
  type ElectronicDocumentDto
} from '../../services/apiService';
import { ColorFigure } from '../ui/ColorFigure';
import type { CupSizesData, SodaTableData } from '../../lib/colorfigures/figures';
import { buildCupSizeOptions, getEffectiveBomMultiplier, getServingEmoji } from '../../lib/servingHelpers';
import { convertRecipeUnitToIngredientUnit } from '../../lib/fifoEngine';

type MobilePosStep = 'tables' | 'menu' | 'comanda';

/**
 * Vista POS 100% móvil estilo Android: 3 pantallas a pantalla completa y Bottom Sheets táctiles.
 */
export const MobilePosView: React.FC = () => {
  const {
    menuConfig,
    ingredients,
    ingredientCategories,
    tables,
    tablesConfig,
    activeTableId,
    setActiveTableId,
    updateTableItems,
    addManualDisposableToTable,
    removeManualDisposableFromTable,
    sendTableToKitchen,
    checkoutAndCloseTable,
    voidTableItemsWithReason,
    transferTable,
    toggleProductActive,
    addTakeoutTable,
    removeTakeoutTable,
    mergeTables,
    unmergeTable,
    themeMode,
    brandHex,
    combos,
    toppingsMaster,
    companyConfig,
    activeCashShift,
    currentUser
  } = useApp();

  const isLight = themeMode !== 'dark';
  const canCheckout =
    !currentUser ||
    currentUser.role === 'admin' ||
    currentUser.role === 'master_tech' ||
    currentUser.role === 'caja';
  const canVoidSent =
    !currentUser ||
    currentUser.role === 'admin' ||
    currentUser.role === 'master_tech' ||
    currentUser.role === 'caja';
  const canManage86 =
    !currentUser ||
    currentUser.role === 'admin' ||
    currentUser.role === 'master_tech' ||
    currentUser.role === 'caja' ||
    currentUser.role === 'barra';
  const isCashOpen = Boolean(activeCashShift);
  const [posFiscalConfig, setPosFiscalConfig] = useState<PosFiscalConfigDto | null>(null);

  const productTaxMap = useMemo(() => {
    const map = new Map<string, '10' | '20' | '30'>();
    for (const line of menuConfig.lines) {
      for (const cat of line.categories) {
        for (const p of cat.products) {
          if (p.taxAffectation === '20' || p.taxAffectation === '30' || p.taxAffectation === '10') {
            map.set(p.id, p.taxAffectation);
          }
        }
      }
    }
    return map;
  }, [menuConfig]);

  useEffect(() => {
    if (!canCheckout) return;
    let mounted = true;
    const loadFiscal = async () => {
      try {
        const cfg = await fetchPosFiscalConfigApi();
        if (mounted) setPosFiscalConfig(cfg);
      } catch {
        // En entornos sin permisos o transición de arranque, mantener null
      }
    };
    void loadFiscal();
    const handleFiscalUpdate = () => {
      void loadFiscal();
    };
    socket.on('fiscal:updated', handleFiscalUpdate);
    return () => {
      mounted = false;
      socket.off('fiscal:updated', handleFiscalUpdate);
    };
  }, [canCheckout]);

  const [step, setStep] = useState<MobilePosStep>('tables');
  const [quickTakeoutTableId, setQuickTakeoutTableId] = useState<string | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'all' | 'salon' | 'terraza' | 'barra' | 'llevar'>('all');
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [showMode86, setShowMode86] = useState<boolean>(false);
  const [posNotice, setPosNotice] = useState<string | null>(null);

  const [selectedLineId, setSelectedLineId] = useState<string>(menuConfig.lines[0]?.id || '');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');

  useEffect(() => {
    if (menuConfig.lines.length > 0) {
      if (!selectedLineId || (!menuConfig.lines.some(l => l.id === selectedLineId) && selectedLineId !== 'combos')) {
        setSelectedLineId(menuConfig.lines[0].id);
      }
    }
  }, [menuConfig.lines, selectedLineId]);

  const activeTable =
    tables.find(t => t.tableId === activeTableId) ||
    tables[0] || {
      tableId: 'default',
      tableName: 'Mesa General',
      status: 'libre' as const,
      items: [],
      enableDisposables: false,
      manualDisposables: [],
      total: 0
    };

  const [localCustomerName, setLocalCustomerName] = useState<string>(activeTable.customerName || '');
  const customerDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setLocalCustomerName(activeTable.customerName || '');
    if (customerDebounceRef.current) {
      clearTimeout(customerDebounceRef.current);
      customerDebounceRef.current = null;
    }
  }, [activeTable.tableId, activeTable.customerName]);

  useEffect(() => {
    return () => {
      if (customerDebounceRef.current) clearTimeout(customerDebounceRef.current);
    };
  }, []);

  // Estados de Bottom Sheets y Modales
  const [activeProductForModal, setActiveProductForModal] = useState<Product | null>(null);
  const [tempModifiers, setTempModifiers] = useState<
    (QuickModifier & { selectedVariantIngredientId?: string; selectedVariantName?: string })[]
  >([]);
  const [tempSlotSelections, setTempSlotSelections] = useState<Record<number, string>>({});
  const [tempServingSelection, setTempServingSelection] = useState<string>('');
  const [tempItemNote, setTempItemNote] = useState<string>('');
  const [variantPickingMod, setVariantPickingMod] = useState<QuickModifier | null>(null);

  const [showMergeSheet, setShowMergeSheet] = useState<boolean>(false);
  const [mergePrimaryId, setMergePrimaryId] = useState<string>('');
  const [mergeSecondaryIds, setMergeSecondaryIds] = useState<string[]>([]);

  const disposableOptions = ingredients.filter(i => i.itemType === 'descartable');
  const [showDisposablesSheet, setShowDisposablesSheet] = useState<boolean>(false);
  const [selectedManualIngId, setSelectedManualIngId] = useState<string>(disposableOptions[0]?.id || '');
  const [manualQty, setManualQty] = useState<number>(1);
  const [manualPrice, setManualPrice] = useState<number>(0);

  const [showPayMethodSheet, setShowPayMethodSheet] = useState<boolean>(false);
  const [checkoutModalMethod, setCheckoutModalMethod] = useState<'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto' | null>(null);
  const [voidTarget, setVoidTarget] = useState<{ mode: 'item' | 'all'; itemId?: string; title: string; hasSent: boolean } | null>(null);
  const [showTransferModal, setShowTransferModal] = useState<boolean>(false);
  const [ticketModalState, setTicketModalState] = useState<{
    order: Order | null;
    electronicDoc?: ElectronicDocumentDto | null;
  } | null>(null);

  const autoDisposablesCost = useMemo(() => {
    if (!activeTable.enableDisposables || activeTable.items.length === 0) return 0;
    let cost = 0;
    activeTable.items.forEach(item => {
      item.recipeBom.forEach(bom => {
        const ing = ingredients.find(i => i.id === bom.ingredientId);
        const isItemDisposable = bom.isDisposable || ing?.itemType === 'descartable';
        if (isItemDisposable && ing) {
          cost += ing.costPerUnit * bom.quantity * item.quantity;
        }
      });
    });
    return Number(cost.toFixed(2));
  }, [activeTable.enableDisposables, activeTable.items, ingredients]);

  const autoDisposablesCharge =
    autoDisposablesCost > 1.5
      ? autoDisposablesCost
      : activeTable.enableDisposables && activeTable.items.length > 0
      ? 1.0
      : 0;

  const activeLine = menuConfig.lines.find(l => l.id === selectedLineId) || menuConfig.lines[0];
  const allProducts = useMemo(
    () => menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products)),
    [menuConfig]
  );

  const rawProducts =
    selectedCategoryId === 'all'
      ? activeLine
        ? activeLine.categories.flatMap(c => c.products)
        : []
      : activeLine
      ? activeLine.categories.find(c => c.id === selectedCategoryId)?.products || []
      : [];

  const displayedProducts = rawProducts.filter(p => {
    const isBase = p.recipeType === 'base' || p.recipeType === 'intermedia' || p.sku.startsWith('SUB-');
    if (isBase) return false;
    if (!showMode86 && p.isActive === false) return false;
    const term = catalogSearch.trim().toLowerCase();
    if (term) {
      const hay = `${p.name} ${p.shortName || ''} ${p.sku}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });

  const getProductStockAlert = (product: Product): boolean => {
    if (!product.recipeBom || product.recipeBom.length === 0) return false;
    return product.recipeBom.some(bom => {
      const ing = ingredients.find(i => i.id === bom.ingredientId);
      return Boolean(ing && (ing.stock < bom.quantity || ing.stock <= 0));
    });
  };

  const getFlavorInfo = (ingredientId: string, requiredQuantity: number = 0.001, requiredUnit?: string) => {
    const ing = ingredients.find(i => i.id === ingredientId);
    const cat = ing?.category
      ? ingredientCategories.find(c => c.id === ing.category || c.name === ing.category)
      : null;
    const reqInIngUnit = ing
      ? convertRecipeUnitToIngredientUnit(
          requiredQuantity,
          requiredUnit || ing.unit,
          ing.unit,
          ing.densityKgPerL
        )
      : requiredQuantity;
    return {
      ing,
      id: ingredientId,
      name: ing?.name || ingredientId,
      emoji: ing?.icon || cat?.icon || '📦',
      stock: ing?.stock || 0,
      unit: ing?.unit || 'und',
      isAvailable: (ing?.stock || 0) >= Math.max(reqInIngUnit, 0.001)
    };
  };

  const addComboToActiveTable = (combo: Combo) => {
    const existingIndex = activeTable.items.findIndex(
      item => item.isCombo && item.comboId === combo.id && item.kitchenStatus === 'pendiente'
    );
    const combinedBom: BomItem[] = [];
    combo.items.forEach(ci => {
      const prod = allProducts.find(p => p.id === ci.productId);
      if (prod) {
        prod.recipeBom.forEach(b => {
          combinedBom.push({
            ingredientId: b.ingredientId,
            quantity: b.quantity * ci.quantity,
            unit: b.unit,
            isDisposable: b.isDisposable
          });
        });
      }
    });

    const newItems: OrderItem[] =
      existingIndex >= 0
        ? activeTable.items.map((item, idx) =>
            idx === existingIndex
              ? {
                  ...item,
                  quantity: item.quantity + 1,
                  itemTotal: Number(((item.quantity + 1) * item.price).toFixed(2))
                }
              : item
          )
        : [
            ...activeTable.items,
            {
              id: `citem-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              productId: combo.id,
              name: combo.name,
              price: combo.price,
              quantity: 1,
              selectedModifiers: [],
              itemTotal: combo.price,
              recipeBom: combinedBom,
              kitchenStatus: 'pendiente',
              addedAt: new Date().toISOString(),
              isCombo: true,
              comboId: combo.id,
              comboItems: combo.items.map(ci => ({
                productId: ci.productId,
                name: ci.name,
                quantity: ci.quantity
              }))
            }
          ];

    updateTableItems(
      activeTable.tableId,
      newItems,
      activeTable.enableDisposables,
      activeTable.customerName,
      activeTable.manualDisposables
    );
  };

  const addItemToActiveTable = (
    product: Product,
    modifiers: (QuickModifier & { selectedVariantIngredientId?: string; selectedVariantName?: string })[],
    selectedSlots?: SelectedFlavorSlot[],
    selectedServing?: SelectedServing,
    itemNotes?: string
  ) => {
    const modTotal = modifiers.reduce((acc, m) => acc + m.priceDelta, 0);
    const unitPrice = product.price + modTotal + (selectedServing?.priceDelta || 0);
    const cleanNote = itemNotes?.trim() || undefined;
    const formattedMods: OrderItemModifier[] = modifiers.map(m => ({
      id: m.id,
      label: m.label,
      priceDelta: m.priceDelta,
      actionType: m.actionType,
      toppingMasterId: m.toppingMasterId,
      ingredientId: m.ingredientId,
      quantity: m.quantity,
      unit: m.unit,
      selectedVariantIngredientId: m.selectedVariantIngredientId,
      selectedVariantName: m.selectedVariantName
    }));

    const modKey = formattedMods.map(m => `${m.id}:${m.selectedVariantIngredientId || ''}`).sort().join(',');
    const slotsKey = (selectedSlots || []).map(s => `${s.slotIndex}:${s.ingredientId}`).sort().join(',');
    const servingKey = selectedServing?.id || '';

    const existingIndex = activeTable.items.findIndex(item => {
      if (item.productId !== product.id || item.kitchenStatus !== 'pendiente') return false;
      if ((item.notes || '') !== (cleanNote || '')) return false;
      const itemModKey = (item.selectedModifiers || [])
        .map(m => `${m.id}:${m.selectedVariantIngredientId || ''}`)
        .sort()
        .join(',');
      const itemSlotsKey = (item.selectedSlots || []).map(s => `${s.slotIndex}:${s.ingredientId}`).sort().join(',');
      return itemModKey === modKey && itemSlotsKey === slotsKey && (item.selectedServing?.id || '') === servingKey;
    });

    const newItems: OrderItem[] =
      existingIndex >= 0
        ? activeTable.items.map((item, idx) =>
            idx === existingIndex
              ? {
                  ...item,
                  quantity: item.quantity + 1,
                  itemTotal: Number(((item.quantity + 1) * item.price).toFixed(2))
                }
              : item
          )
        : [
            ...activeTable.items,
            {
              id: `${product.id}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              productId: product.id,
              name: product.shortName || product.name,
              price: unitPrice,
              quantity: 1,
              selectedModifiers: formattedMods,
              selectedSlots,
              selectedServing,
              notes: cleanNote,
              itemTotal: unitPrice,
              recipeBom: product.recipeBom,
              kitchenStatus: 'pendiente'
            }
          ];

    updateTableItems(
      activeTable.tableId,
      newItems,
      activeTable.enableDisposables,
      activeTable.customerName,
      activeTable.manualDisposables
    );
  };

  const handleOpenModifiers = (product: Product) => {
    setActiveProductForModal(product);
    setTempModifiers([]);
    setTempItemNote('');
    setVariantPickingMod(null);

    const initialSlots: Record<number, string> = {};
    (product.flavorSlots || []).forEach(slot => {
      let allowed: string[] = [];
      if (slot.allowedIngredientIds && slot.allowedIngredientIds.length > 0) {
        allowed = slot.allowedIngredientIds;
      } else if (slot.category && slot.category !== 'todas') {
        allowed = ingredients.filter(i => i.category === slot.category).map(i => i.id);
      } else {
        allowed = ingredients.map(i => i.id);
      }
      const firstAvail =
        allowed.find(id => {
          const ing = ingredients.find(i => i.id === id);
          return ing && ing.stock >= (slot.quantity || 0.05);
        }) ||
        allowed[0] ||
        '';
      if (firstAvail) initialSlots[slot.slotIndex] = firstAvail;
    });
    setTempSlotSelections(initialSlots);
    setTempServingSelection(product.servingOptions?.[0]?.id || '');
  };

  const toggleModalModifier = (mod: QuickModifier) => {
    const masterTop = mod.toppingMasterId
      ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
      : toppingsMaster.find(t => t.name.toLowerCase() === mod.label.toLowerCase());
    const hasVariants = Boolean(mod.hasVariants || masterTop?.hasVariants);

    if (hasVariants) {
      const alreadySelected = tempModifiers.some(m => m.id === mod.id);
      if (alreadySelected && variantPickingMod?.id !== mod.id) {
        setTempModifiers(prev => prev.filter(m => m.id !== mod.id));
        setVariantPickingMod(null);
        return;
      }
      let allowedIngredientIds = mod.allowedIngredientIds || masterTop?.allowedIngredientIds;
      if (!allowedIngredientIds || allowedIngredientIds.length === 0) {
        const targetCat = mod.variantCategory || masterTop?.variantCategory || masterTop?.category;
        allowedIngredientIds =
          targetCat && targetCat !== 'todas'
            ? ingredients.filter(i => i.category === targetCat).map(i => i.id)
            : ingredients.map(i => i.id);
      }
      setVariantPickingMod({ ...mod, hasVariants: true, allowedIngredientIds });
      return;
    }

    setTempModifiers(prev =>
      prev.some(m => m.id === mod.id) ? prev.filter(m => m.id !== mod.id) : [...prev, mod]
    );
  };

  const handleSelectModifierVariant = (mod: QuickModifier, variantIngId: string) => {
    const info = getFlavorInfo(variantIngId);
    const updatedMod = {
      ...mod,
      label: `+ ${mod.label.replace(/^\+\s*/, '')} (${info.name})`,
      selectedVariantIngredientId: variantIngId,
      selectedVariantName: info.name
    };
    setTempModifiers(prev =>
      prev.some(m => m.id === mod.id)
        ? prev.map(m => (m.id === mod.id ? updatedMod : m))
        : [...prev, updatedMod]
    );
    setVariantPickingMod(null);
  };

  const confirmModalAdd = () => {
    if (!activeProductForModal) return;
    for (const slot of activeProductForModal.flavorSlots || []) {
      if (slot.required && !tempSlotSelections[slot.slotIndex]) {
        setPosNotice(`Selecciona una opción para ${slot.label}.`);
        return;
      }
    }

    const formattedSlots: SelectedFlavorSlot[] = (activeProductForModal.flavorSlots || []).map(slot => {
      const ingId = tempSlotSelections[slot.slotIndex];
      const info = getFlavorInfo(ingId);
      return {
        slotIndex: slot.slotIndex,
        slotLabel: slot.label,
        ingredientId: ingId,
        ingredientName: info.name,
        quantity: slot.quantity,
        unit: slot.unit
      };
    });

    const foundServing = activeProductForModal.servingOptions?.find(s => s.id === tempServingSelection);
    const selectedServingObj: SelectedServing | undefined = foundServing
      ? {
          id: foundServing.id,
          name: foundServing.name,
          ingredientId: foundServing.ingredientId,
          disposables: foundServing.disposables,
          priceDelta: foundServing.priceDelta,
          bomMultiplier: foundServing.bomMultiplier,
          visualKind: foundServing.visualKind
        }
      : undefined;

    addItemToActiveTable(
      activeProductForModal,
      tempModifiers,
      formattedSlots.length > 0 ? formattedSlots : undefined,
      selectedServingObj,
      tempItemNote
    );
    setActiveProductForModal(null);
    setTempModifiers([]);
    setTempSlotSelections({});
    setTempServingSelection('');
    setTempItemNote('');
    setVariantPickingMod(null);
  };

  const updateItemQuantity = (cartItemId: string, delta: number) => {
    const targetItem = activeTable.items.find(i => i.id === cartItemId);
    if (!targetItem) return;

    if (
      delta < 0 &&
      targetItem.quantity + delta <= 0 &&
      (targetItem.kitchenStatus === 'en_preparacion' || targetItem.kitchenStatus === 'entregado')
    ) {
      if (!canVoidSent) {
        setPosNotice('Solo Caja o Admin puede anular ítems ya enviados a barra.');
        return;
      }
      setVoidTarget({
        mode: 'item',
        itemId: targetItem.id,
        title: `Anular "${targetItem.name}"`,
        hasSent: true
      });
      return;
    }

    if (targetItem.kitchenStatus === 'entregado' && delta > 0) {
      const newLine: OrderItem = {
        ...targetItem,
        id: `${targetItem.productId}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        quantity: delta,
        itemTotal: Number((delta * targetItem.price).toFixed(2)),
        kitchenStatus: 'pendiente'
      };
      updateTableItems(
        activeTable.tableId,
        [...activeTable.items, newLine],
        activeTable.enableDisposables,
        activeTable.customerName,
        activeTable.manualDisposables
      );
      return;
    }

    const updated = activeTable.items
      .map(item => {
        if (item.id !== cartItemId) return item;
        const newQty = item.quantity + delta;
        return newQty > 0 ? { ...item, quantity: newQty, itemTotal: Number((newQty * item.price).toFixed(2)) } : null;
      })
      .filter(Boolean) as OrderItem[];

    updateTableItems(
      activeTable.tableId,
      updated,
      activeTable.enableDisposables,
      activeTable.customerName,
      activeTable.manualDisposables
    );
  };

  const removeItemFromTable = (cartItemId: string) => {
    const targetItem = activeTable.items.find(i => i.id === cartItemId);
    if (!targetItem) return;
    if (targetItem.kitchenStatus === 'en_preparacion' || targetItem.kitchenStatus === 'entregado') {
      if (!canVoidSent) {
        setPosNotice('Solo Caja o Admin puede anular ítems ya enviados a barra.');
        return;
      }
      setVoidTarget({
        mode: 'item',
        itemId: cartItemId,
        title: `Anular "${targetItem.name}"`,
        hasSent: true
      });
      return;
    }
    updateTableItems(
      activeTable.tableId,
      activeTable.items.filter(i => i.id !== cartItemId),
      activeTable.enableDisposables,
      activeTable.customerName,
      activeTable.manualDisposables
    );
  };

  const clearActiveTable = () => {
    const hasSentItems = activeTable.items.some(
      it => it.kitchenStatus === 'en_preparacion' || it.kitchenStatus === 'entregado'
    );
    if (hasSentItems && !canVoidSent) {
      setPosNotice('Solo Caja o Admin puede anular una comanda ya enviada.');
      return;
    }
    if (hasSentItems || activeTable.items.length > 0) {
      setVoidTarget({
        mode: 'all',
        title: `Vaciar / Anular ${activeTable.tableName}`,
        hasSent: hasSentItems
      });
      return;
    }
    updateTableItems(activeTable.tableId, [], activeTable.enableDisposables, '', []);
  };

  const handleCustomerNameChange = (value: string) => {
    setLocalCustomerName(value);
    if (customerDebounceRef.current) clearTimeout(customerDebounceRef.current);
    const tid = activeTable.tableId;
    const itemsSnap = activeTable.items;
    const dispSnap = activeTable.enableDisposables;
    const manualSnap = activeTable.manualDisposables;
    customerDebounceRef.current = setTimeout(() => {
      updateTableItems(tid, itemsSnap, dispSnap, value, manualSnap);
    }, 400);
  };

  const unsentItemsCount = activeTable.items.filter(
    i => !i.kitchenStatus || i.kitchenStatus === 'pendiente'
  ).length;
  const canSendToKitchen = unsentItemsCount > 0 && isCashOpen;

  const handleSendToKitchen = () => {
    if (!isCashOpen) {
      setPosNotice('Caja cerrada: pide a Caja o Admin abrir un turno.');
      return;
    }
    if (activeTable.items.length === 0) return;
    sendTableToKitchen(activeTable.tableId);
    window.GastroAndroidBridge?.vibrate?.(80);
    setStep('tables');
  };

  const physicalUnmerged = tables.filter(t => !t.tableId.startsWith('llevar') && !t.mergedParentId);

  return (
    <div className="flex-1 flex flex-col overflow-hidden min-h-0 relative">
      {/* ================================================================= */}
      {/* VISTA A: SALÓN DE MESAS                                           */}
      {/* ================================================================= */}
      {step === 'tables' && (
        <div className="flex-1 flex flex-col overflow-hidden min-h-0">
          {/* Resumen + Zonas */}
          <div
            className={`px-3 pt-2.5 pb-2 border-b space-y-2.5 shrink-0 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                {tables.filter(t => t.status === 'libre' && !t.mergedParentId).length} Libres
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300">
                {tables.filter(t => t.status === 'en_preparacion').length} En Barra
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300">
                {tables.filter(t => t.status === 'por_cobrar').length} Por Cobrar
              </span>
            </div>

            {!isCashOpen && (
              <div
                className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                  isLight
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                }`}
              >
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Caja cerrada: no se pueden emitir nuevas comandas.</span>
              </div>
            )}

            {/* Tira horizontal deslizable de zonas */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: 'all' as const, label: 'Todas' },
                { id: 'salon' as const, label: '🍽️ Salón' },
                { id: 'terraza' as const, label: '🌿 Terraza' },
                { id: 'barra' as const, label: '🥤 Barra' },
                { id: 'llevar' as const, label: '🛍️ Llevar' }
              ].map(z => {
                const count = tables.filter(tbl => {
                  if (z.id === 'all') return true;
                  if (z.id === 'llevar') return tbl.tableId.startsWith('llevar');
                  const cfg = tablesConfig.find(tc => tc.id === tbl.tableId);
                  return cfg?.zone === z.id && !tbl.tableId.startsWith('llevar');
                }).length;
                if (z.id !== 'all' && count === 0) return null;
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => setZoneFilter(z.id)}
                    className={`h-10 px-3.5 rounded-full text-xs font-black whitespace-nowrap shrink-0 transition-all border ${
                      zoneFilter === z.id
                        ? 'bg-orange-600 text-white border-orange-500 shadow-sm'
                        : isLight
                        ? 'bg-slate-100 text-slate-700 border-slate-300'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {z.label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lista vertical de mesas (1 columna ancha táctil) */}
          <div className="flex-1 overflow-y-auto p-3 pb-24 space-y-2.5">
            {tables
              .filter(tbl => {
                if (zoneFilter === 'all') return true;
                if (zoneFilter === 'llevar') return tbl.tableId.startsWith('llevar');
                const cfg = tablesConfig.find(tc => tc.id === tbl.tableId);
                return cfg?.zone === zoneFilter && !tbl.tableId.startsWith('llevar');
              })
              .map(tbl => {
                const inKitchen = tbl.status === 'en_preparacion';
                const toPay = tbl.status === 'por_cobrar';
                const isFree = tbl.status === 'libre';
                const isTakeout = tbl.tableId.startsWith('llevar');
                const isMergedChild = Boolean(tbl.mergedParentId);
                const isMergedPrimary = Boolean(tbl.mergedChildren && tbl.mergedChildren.length > 0);
                const parentTable = isMergedChild
                  ? tables.find(t => t.tableId === tbl.mergedParentId)
                  : undefined;

                const stripeColor = isMergedChild
                  ? 'bg-orange-400'
                  : inKitchen
                  ? 'bg-cyan-500'
                  : toPay
                  ? 'bg-purple-500'
                  : isFree
                  ? 'bg-emerald-500'
                  : 'bg-amber-500';

                const badgeText = isMergedChild
                  ? 'Unida'
                  : inKitchen
                  ? 'En Barra'
                  : toPay
                  ? 'Por Cobrar'
                  : isFree
                  ? 'Libre'
                  : 'En Toma';

                const badgeCls = isMergedChild
                  ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
                  : inKitchen
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : toPay
                  ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300'
                  : isFree
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300';

                const tblConfig = tablesConfig.find(
                  t => t.id === tbl.tableId || t.numberName === tbl.tableName
                );
                const mergedCapacity = isMergedPrimary
                  ? [tbl.tableId, ...(tbl.mergedChildren || [])].reduce((sum, tid) => {
                      const cfg = tablesConfig.find(tc => tc.id === tid);
                      return sum + (cfg?.capacity || 4);
                    }, 0)
                  : tblConfig?.capacity || 4;
                const totalItemsQty = tbl.items.reduce((acc, it) => acc + it.quantity, 0);
                const tableStatusKey: SodaTableData['status'] = inKitchen
                  ? 'en_preparacion'
                  : toPay
                  ? 'por_cobrar'
                  : isFree
                  ? 'libre'
                  : 'en_toma';

                return (
                  <div
                    key={tbl.tableId}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isMergedChild && tbl.mergedParentId) {
                        setActiveTableId(tbl.mergedParentId);
                      } else {
                        setActiveTableId(tbl.tableId);
                      }
                      setStep('menu');
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveTableId(isMergedChild && tbl.mergedParentId ? tbl.mergedParentId : tbl.tableId);
                        setStep('menu');
                      }
                    }}
                    className={`rounded-2xl border overflow-hidden flex shadow-sm active:scale-[0.99] transition-all cursor-pointer ${
                      isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className={`w-2 shrink-0 ${stripeColor}`} />
                    <div
                      className={`w-20 h-16 my-auto ml-2.5 rounded-xl border p-1 flex items-center justify-center shrink-0 ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <ColorFigure
                        figureId="sodaTable"
                        raw={true}
                        hand={false}
                        brandHex={brandHex}
                        fitKey={isTakeout ? 'takeout' : isMergedPrimary ? 'table-merged' : 'table'}
                        data={{
                          status: tableStatusKey,
                          itemCount: totalItemsQty,
                          capacity: mergedCapacity,
                          isTakeout
                        } satisfies SodaTableData}
                        className="w-full h-full"
                        ariaLabel={`Estado visual de ${tbl.tableName}`}
                      />
                    </div>
                    <div className="flex-1 p-3 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-lg font-black truncate">{tbl.tableName}</h3>
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold shrink-0 ${badgeCls}`}>
                            {badgeText}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {tbl.total > 0 && (
                            <span className="text-lg font-mono font-black text-emerald-600 dark:text-emerald-400">
                              S/ {tbl.total.toFixed(2)}
                            </span>
                          )}
                          {isTakeout && tbl.tableId !== 'llevar' && (
                            <button
                              type="button"
                              aria-label="Eliminar pedido para llevar"
                              onClick={e => {
                                e.stopPropagation();
                                removeTakeoutTable(tbl.tableId);
                              }}
                              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-500"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                          <ChevronRight className="w-5 h-5 text-slate-400" />
                        </div>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between gap-2 flex-wrap">
                        {isMergedChild ? (
                          <span className="text-xs font-bold text-orange-600 dark:text-orange-300">
                            Cuenta unida a {parentTable?.tableName || 'Principal'}
                          </span>
                        ) : tbl.items.length > 0 ? (
                          <p className="text-sm text-slate-600 dark:text-slate-300 truncate">
                            {tbl.items
                              .slice(0, 2)
                              .map(it => `${it.quantity}x ${it.name}`)
                              .join(' · ')}
                            {tbl.items.length > 2 ? ` (+${tbl.items.length - 2})` : ''}
                          </p>
                        ) : (
                          <span className="text-sm text-slate-400">
                            {isTakeout ? 'Para llevar · Toca para pedir' : 'Disponible · Toca para pedir'}
                          </span>
                        )}

                        {isMergedPrimary && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              unmergeTable(tbl.tableId);
                            }}
                            className="px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-black inline-flex items-center gap-1"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                            <span>Separar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Dock inferior de acciones del salón */}
          <div
            className={`absolute bottom-0 left-0 right-0 p-3 border-t grid grid-cols-2 gap-2.5 z-20 ${
              isLight ? 'bg-white/95 border-slate-200' : 'bg-slate-900/95 border-slate-800'
            }`}
          >
            <button
              type="button"
              disabled={physicalUnmerged.length < 2}
              onClick={() => {
                setMergePrimaryId(physicalUnmerged[0]?.tableId || '');
                setMergeSecondaryIds([]);
                setShowMergeSheet(true);
              }}
              className={`h-12 rounded-xl border font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 active:scale-95 ${
                isLight
                  ? 'bg-orange-50 border-orange-300 text-orange-800'
                  : 'bg-slate-800 border-orange-500/40 text-orange-300'
              }`}
            >
              <Link2 className="w-4 h-4" />
              <span>Unir Mesas</span>
            </button>

            <button
              type="button"
              disabled={!isCashOpen}
              onClick={() => {
                if (!isCashOpen) return;
                const tid = addTakeoutTable();
                setQuickTakeoutTableId(canCheckout ? tid : null);
                setActiveTableId(tid);
                setStep('menu');
              }}
              className={`h-12 rounded-xl disabled:opacity-40 text-white font-black text-sm flex items-center justify-center gap-2 shadow-md active:scale-95 ${
                canCheckout ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-cyan-600 hover:bg-cyan-500'
              }`}
            >
              {canCheckout ? <Sparkles className="w-4 h-4" /> : <Plus className="w-5 h-5" />}
              <span>{canCheckout ? 'Venta Rápida' : 'Para Llevar'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VISTA B: CARTA / MENÚ DE LA MESA                                  */}
      {/* ================================================================= */}
      {step === 'menu' && (
        <div className="flex-1 flex flex-col overflow-hidden min-h-0">
          {/* Cabecera sticky de mesa */}
          <div
            className={`h-13 px-2.5 py-1.5 border-b flex items-center justify-between gap-2 shrink-0 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (quickTakeoutTableId && activeTable.tableId === quickTakeoutTableId && activeTable.items.length === 0) {
                    removeTakeoutTable(quickTakeoutTableId);
                  }
                  setQuickTakeoutTableId(null);
                  setStep('tables');
                }}
                aria-label="Volver al Salón de Mesas"
                className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 active:scale-95 ${
                  isLight ? 'bg-slate-100 border-slate-300 text-slate-800' : 'bg-slate-800 border-slate-700 text-white'
                }`}
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h2 className="text-base font-black truncate leading-tight">{activeTable.tableName}</h2>
                <p className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  Total: S/ {activeTable.total.toFixed(2)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activeTable.mergedChildren && activeTable.mergedChildren.length > 0 && (
                <button
                  type="button"
                  onClick={() => unmergeTable(activeTable.tableId)}
                  className="h-10 px-2.5 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-black flex items-center gap-1"
                >
                  <Unlink className="w-4 h-4" />
                  <span>Separar</span>
                </button>
              )}

              {activeTable.items.length > 0 &&
                !activeTable.mergedChildren?.length &&
                !activeTable.tableId.startsWith('llevar') && (
                  <button
                    type="button"
                    onClick={() => setShowTransferModal(true)}
                    aria-label="Cambiar de mesa"
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center ${
                      isLight ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-slate-800 border-slate-700 text-slate-200'
                    }`}
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                  </button>
                )}

              {canManage86 && (
                <button
                  type="button"
                  onClick={() => setShowMode86(prev => !prev)}
                  aria-label="Modo 86 productos agotados"
                  className={`h-10 px-2.5 rounded-xl border text-xs font-black flex items-center gap-1 ${
                    showMode86
                      ? 'bg-rose-600 text-white border-rose-500'
                      : isLight
                      ? 'bg-slate-100 border-slate-300 text-slate-700'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  <Power className="w-4 h-4" />
                  <span>86</span>
                </button>
              )}
            </div>
          </div>

          {/* Selector de líneas */}
          <div
            className={`px-3 py-2 border-b flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0 ${
              isLight ? 'bg-slate-100 border-slate-200' : 'bg-slate-950 border-slate-800'
            }`}
          >
            {menuConfig.lines.map(line => {
              const selected = selectedLineId === line.id;
              return (
                <button
                  key={line.id}
                  type="button"
                  onClick={() => {
                    setSelectedLineId(line.id);
                    setSelectedCategoryId('all');
                  }}
                  className={`h-10 px-4 rounded-xl text-sm font-black whitespace-nowrap shrink-0 transition-all ${
                    selected
                      ? line.theme?.activeTabClass || 'bg-orange-600 text-white shadow-sm'
                      : isLight
                      ? 'bg-white text-slate-700 border border-slate-300'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {line.name}
                </button>
              );
            })}
            {combos.filter(c => c.isActive).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedLineId('combos');
                  setSelectedCategoryId('all');
                }}
                className={`h-10 px-4 rounded-xl text-sm font-black whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  selectedLineId === 'combos'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : isLight
                    ? 'bg-white text-slate-700 border border-slate-300'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                <span>Combos</span>
              </button>
            )}
          </div>

          {/* Buscador y categorías */}
          {selectedLineId !== 'combos' && (
            <div
              className={`px-3 py-2 border-b space-y-2 shrink-0 ${
                isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
              }`}
            >
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-3.5 text-slate-400" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={e => setCatalogSearch(e.target.value)}
                  placeholder="Buscar producto o SKU..."
                  className={`w-full h-11 pl-10 pr-10 rounded-xl border text-base font-medium focus:outline-none ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-orange-500'
                      : 'bg-slate-950 border-slate-700 text-white focus:border-orange-400'
                  }`}
                />
                {catalogSearch && (
                  <button
                    type="button"
                    onClick={() => setCatalogSearch('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2 top-2 w-7 h-7 flex items-center justify-center text-slate-400"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={`h-9 px-3.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 ${
                    selectedCategoryId === 'all'
                      ? 'bg-orange-600 text-white'
                      : isLight
                      ? 'bg-slate-100 text-slate-700'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  Todos
                </button>
                {(activeLine?.categories || [])
                  .filter(cat => {
                    if (cat.id === 'cat-subrecetas-base') return false;
                    if (
                      cat.products.length > 0 &&
                      cat.products.every(p => p.recipeType === 'base' || p.recipeType === 'intermedia' || p.sku.startsWith('SUB-'))
                    ) {
                      return false;
                    }
                    return true;
                  })
                  .map(cat => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={`h-9 px-3.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 ${
                        selectedCategoryId === cat.id
                          ? 'bg-orange-600 text-white'
                          : isLight
                          ? 'bg-slate-100 text-slate-700'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Lista vertical de productos o combos (1 columna completa) */}
          <div className="flex-1 overflow-y-auto p-3 pb-24 space-y-2.5">
            {showMode86 && selectedLineId !== 'combos' && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                <span>Modo 86: toca un plato para pausar o reactivar.</span>
                <button
                  type="button"
                  onClick={() => setShowMode86(false)}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-black"
                >
                  Listo
                </button>
              </div>
            )}

            {selectedLineId === 'combos' ? (
              combos.filter(c => c.isActive).map(combo => (
                <button
                  key={combo.id}
                  type="button"
                  onClick={() => addComboToActiveTable(combo)}
                  className={`w-full p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-all ${
                    isLight
                      ? 'bg-amber-50 border-amber-300 text-slate-900'
                      : 'bg-amber-950/30 border-amber-500/40 text-amber-100'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-black leading-snug line-clamp-2">{combo.name}</h3>
                    <p className="text-base font-mono font-black text-amber-600 dark:text-amber-400 mt-1">
                      S/ {combo.price.toFixed(2)}
                    </p>
                  </div>
                  <span className="w-12 h-12 rounded-full bg-amber-500 text-slate-950 text-2xl font-black flex items-center justify-center shrink-0">
                    +
                  </span>
                </button>
              ))
            ) : (
              displayedProducts.map(product => {
                const hasSlots = Boolean(product.flavorSlots && product.flavorSlots.length > 0);
                const hasModifiers =
                  hasSlots ||
                  Boolean(product.quickModifiers && product.quickModifiers.length > 0) ||
                  Boolean(product.servingOptions && product.servingOptions.length > 0);
                const isLowStock = getProductStockAlert(product);
                const isPaused = product.isActive === false;

                return (
                  <div
                    key={product.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (showMode86) {
                        toggleProductActive(product.id);
                        return;
                      }
                      if (isPaused) return;
                      if (hasModifiers) handleOpenModifiers(product);
                      else addItemToActiveTable(product, []);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (showMode86) toggleProductActive(product.id);
                        else if (!isPaused) {
                          if (hasModifiers) handleOpenModifiers(product);
                          else addItemToActiveTable(product, []);
                        }
                      }
                    }}
                    className={`w-full p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-all cursor-pointer ${
                      isPaused
                        ? 'opacity-60 border-rose-500/60'
                        : isLowStock
                        ? 'border-amber-400 ring-1 ring-amber-400/50'
                        : isLight
                        ? 'bg-white border-slate-200'
                        : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        {isPaused && (
                          <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-black">
                            AGOTADO
                          </span>
                        )}
                        {!isPaused && hasSlots && (
                          <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[11px] font-bold">
                            ⚙️ Opciones
                          </span>
                        )}
                        {!isPaused && !hasSlots && hasModifiers && (
                          <span className="px-2 py-0.5 rounded bg-orange-500/15 text-orange-700 dark:text-orange-300 text-[11px] font-bold">
                            + Extras
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-black leading-snug line-clamp-2">{product.name}</h3>
                      <p className="text-base font-mono font-black text-emerald-600 dark:text-emerald-400 mt-1">
                        S/ {product.price.toFixed(2)}
                      </p>
                    </div>

                    {showMode86 ? (
                      <span
                        className={`px-3.5 py-2.5 rounded-xl text-xs font-black shrink-0 ${
                          isPaused
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        {isPaused ? 'Reactivar' : 'Pausar'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Añadir ${product.name}`}
                        onClick={e => {
                          e.stopPropagation();
                          if (isPaused) return;
                          if (hasSlots) handleOpenModifiers(product);
                          else addItemToActiveTable(product, []);
                        }}
                        className="w-12 h-12 rounded-full bg-orange-600 hover:bg-orange-500 text-white text-2xl font-black flex items-center justify-center shadow-md shrink-0 active:scale-90"
                      >
                        +
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Barra flotante Ver Comanda / Cobrar en 1 paso */}
          {activeTable.items.length > 0 && (
            <div className="absolute bottom-3 left-3 right-3 z-20 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep('comanda')}
                className="flex-1 h-14 px-4 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white font-black shadow-2xl shadow-orange-600/40 flex items-center justify-between active:scale-[0.99] transition-all"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-white text-orange-600 text-sm font-black flex items-center justify-center">
                    {activeTable.items.length}
                  </span>
                  <span className="text-base">Ver Comanda</span>
                </div>
                <span className="text-lg font-mono font-black">
                  S/ {activeTable.total.toFixed(2)} →
                </span>
              </button>
              {canCheckout && isCashOpen && (
                <button
                  type="button"
                  onClick={() => setShowPayMethodSheet(true)}
                  className="h-14 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm shadow-2xl shadow-emerald-600/40 flex items-center gap-1.5 shrink-0 active:scale-95 transition-all"
                >
                  <Banknote className="w-5 h-5" />
                  <span>Cobrar</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* VISTA C: COMANDA & COBRO                                          */}
      {/* ================================================================= */}
      {step === 'comanda' && (
        <div className="flex-1 flex flex-col overflow-hidden min-h-0">
          {/* Cabecera */}
          <div
            className={`px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setStep('menu')}
                className={`h-11 px-3 rounded-xl border font-black text-sm flex items-center gap-1.5 shrink-0 ${
                  isLight ? 'bg-slate-100 border-slate-300 text-slate-800' : 'bg-slate-800 border-slate-700 text-white'
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Carta</span>
              </button>
              <div className="min-w-0">
                <h2 className="text-base font-black truncate">{activeTable.tableName}</h2>
                <p className="text-xs text-slate-500">
                  {activeTable.items.length} {activeTable.items.length === 1 ? 'ítem' : 'ítems'}
                </p>
              </div>
            </div>

            {activeTable.items.length > 0 && (
              <button
                type="button"
                onClick={clearActiveTable}
                className="h-10 px-3 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-black flex items-center gap-1 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                <span>Vaciar</span>
              </button>
            )}
          </div>

          {/* Lista de ítems y opciones */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* Descartables y Nota Cliente */}
            <div
              className={`rounded-2xl border p-3 space-y-2.5 ${
                isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Package className="w-5 h-5 text-purple-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-black">Descartables Pedido</p>
                    <p className="text-xs text-slate-500">Vasos y cajas de receta</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedManualIngId(disposableOptions[0]?.id || '');
                      setManualQty(1);
                      setManualPrice(0);
                      setShowDisposablesSheet(true);
                    }}
                    className="h-9 px-2.5 rounded-lg bg-purple-600/15 border border-purple-500/30 text-purple-700 dark:text-purple-300 text-xs font-black"
                  >
                    + Táper
                  </button>
                  <button
                    type="button"
                    aria-label="Activar descartables"
                    onClick={() =>
                      updateTableItems(
                        activeTable.tableId,
                        activeTable.items,
                        !activeTable.enableDisposables,
                        activeTable.customerName,
                        activeTable.manualDisposables
                      )
                    }
                    className={`w-12 h-7 rounded-full p-1 transition-all flex items-center ${
                      activeTable.enableDisposables ? 'bg-purple-600 justify-end' : 'bg-slate-400 dark:bg-slate-700 justify-start'
                    }`}
                  >
                    <div className="w-5 h-5 rounded-full bg-white shadow" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <User className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={localCustomerName}
                  onChange={e => handleCustomerNameChange(e.target.value)}
                  placeholder="Cliente / Nota de mesa..."
                  className="w-full bg-transparent text-base font-medium focus:outline-none"
                />
              </div>
            </div>

            {activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0 ? (
              <div className="py-12 text-center">
                <Coffee className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                <p className="text-base font-bold">Comanda vacía</p>
                <p className="text-sm text-slate-500 mt-1">Vuelve a la carta para añadir productos.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeTable.items.map(item => {
                  const missingBom = item.recipeBom?.find(b => {
                    const ing = ingredients.find(i => i.id === b.ingredientId);
                    return ing && (ing.stock < b.quantity * item.quantity || ing.stock <= 0);
                  });
                  const missingIng = missingBom ? ingredients.find(i => i.id === missingBom.ingredientId) : null;

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-3.5 space-y-2 ${
                        isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-base font-black leading-snug">{item.name}</span>
                        <span className="text-base font-mono font-black text-emerald-600 dark:text-emerald-400 shrink-0">
                          S/ {item.itemTotal.toFixed(2)}
                        </span>
                      </div>

                      {item.selectedServing && (() => {
                        const sMult = getEffectiveBomMultiplier(item.selectedServing);
                        return (
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 flex-wrap">
                            <span>{getServingEmoji(item.selectedServing.name, item.selectedServing.visualKind)}</span>
                            <span>Servir: {item.selectedServing.name}</span>
                            {sMult !== 1 && (
                              <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-mono font-black">
                                ×{sMult}
                              </span>
                            )}
                          </p>
                        );
                      })()}

                      {item.selectedSlots && item.selectedSlots.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {item.selectedSlots.map((s, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded-lg bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-xs font-bold"
                            >
                              ✨ {s.slotLabel ? `${s.slotLabel}: ` : ''}{s.ingredientName}
                            </span>
                          ))}
                        </div>
                      )}

                      {item.selectedModifiers.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {item.selectedModifiers.map(mod => (
                            <span
                              key={mod.id}
                              className={`px-2 py-0.5 rounded-lg text-xs font-bold ${
                                isLight ? 'bg-slate-100 text-slate-700' : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {mod.label}
                              {mod.priceDelta > 0 ? ` (+S/${mod.priceDelta.toFixed(2)})` : ''}
                            </span>
                          ))}
                        </div>
                      )}

                      {item.notes && (
                        <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                          📝 {item.notes}
                        </p>
                      )}

                      {missingIng && (
                        <p className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Stock bajo: {missingIng.name}</span>
                        </p>
                      )}

                      <div className="flex items-center justify-between pt-1">
                        <div
                          className={`flex items-center rounded-xl border p-0.5 ${
                            isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-800 border-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => updateItemQuantity(item.id, -1)}
                            aria-label="Disminuir cantidad"
                            className="w-11 h-11 rounded-lg flex items-center justify-center"
                          >
                            <Minus className="w-5 h-5" />
                          </button>
                          <span className="px-4 text-base font-black font-mono">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateItemQuantity(item.id, 1)}
                            aria-label="Aumentar cantidad"
                            className="w-11 h-11 rounded-lg flex items-center justify-center"
                          >
                            <Plus className="w-5 h-5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItemFromTable(item.id)}
                          className="h-11 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-600 dark:text-slate-300"
                        >
                          Quitar
                        </button>
                      </div>
                    </div>
                  );
                })}

                {activeTable.enableDisposables && activeTable.items.length > 0 && (
                  <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-between text-sm font-bold">
                    <span>Descartables automáticos</span>
                    <span className="font-mono">+S/ {autoDisposablesCharge.toFixed(2)}</span>
                  </div>
                )}

                {(activeTable.manualDisposables || []).map(manual => (
                  <div
                    key={manual.ingredientId}
                    className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-between text-sm font-bold"
                  >
                    <span>
                      {manual.quantity}x {manual.name}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono">S/ {(manual.quantity * manual.unitPrice).toFixed(2)}</span>
                      <button
                        type="button"
                        onClick={() => removeManualDisposableFromTable(activeTable.tableId, manual.ingredientId)}
                        className="p-1 text-rose-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Dock inferior fijo */}
          <div
            className={`p-3 border-t space-y-2.5 shrink-0 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            {posNotice && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                <span>{posNotice}</span>
                <button type="button" onClick={() => setPosNotice(null)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex items-baseline justify-between">
              <span className="text-sm font-black uppercase text-slate-500">Total Mesa</span>
              <span className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400">
                S/ {activeTable.total.toFixed(2)}
              </span>
            </div>

            <button
              type="button"
              disabled={!canSendToKitchen}
              onClick={handleSendToKitchen}
              className={`w-full h-12 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                canSendToKitchen
                  ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-lg shadow-cyan-600/30 active:scale-[0.99]'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500 opacity-60'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>
                {!isCashOpen
                  ? 'CAJA CERRADA'
                  : unsentItemsCount > 0
                  ? `ENVIAR COMANDA A BARRA (${unsentItemsCount})`
                  : activeTable.items.length === 0
                  ? 'SIN ÍTEMS'
                  : 'ENVIADO A BARRA'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0}
                onClick={() => setTicketModalState({ order: null })}
                className={`h-11 rounded-xl border font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-40 ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-800' : 'bg-slate-800 border-slate-700 text-slate-200'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>Pre-cuenta</span>
              </button>

              {canCheckout ? (
                <button
                  type="button"
                  disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
                  onClick={() => setShowPayMethodSheet(true)}
                  className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-sm flex items-center justify-center gap-1.5 shadow"
                >
                  <Banknote className="w-4 h-4" />
                  <span>Cobrar</span>
                </button>
              ) : (
                <div className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs font-bold text-slate-500">
                  Cobro en Caja
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* BOTTOM SHEET 1: PERSONALIZACIÓN DE RECETA / OPCIONES              */}
      {/* ================================================================= */}
      {activeProductForModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center">
          <div
            className={`w-full max-w-lg max-h-[88vh] rounded-t-3xl border-t flex flex-col overflow-hidden ${
              isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-lg font-black truncate">{activeProductForModal.name}</h3>
                <p className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  Base: S/ {activeProductForModal.price.toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveProductForModal(null);
                  setVariantPickingMod(null);
                }}
                className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center font-bold"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {(activeProductForModal.flavorSlots || []).map(slot => {
                const selectedIngId = tempSlotSelections[slot.slotIndex];
                const allowedIds =
                  slot.allowedIngredientIds && slot.allowedIngredientIds.length > 0
                    ? slot.allowedIngredientIds
                    : slot.category && slot.category !== 'todas'
                    ? ingredients.filter(i => i.category === slot.category).map(i => i.id)
                    : ingredients.map(i => i.id);

                return (
                  <div key={slot.slotIndex} className="space-y-2">
                    <p className="text-xs font-black uppercase text-cyan-600 dark:text-cyan-400">
                      ✨ {slot.label}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {allowedIds.map(ingId => {
                        const info = getFlavorInfo(ingId, slot.quantity, slot.unit);
                        const selected = selectedIngId === ingId;
                        return (
                          <button
                            key={ingId}
                            type="button"
                            disabled={!info.isAvailable}
                            onClick={() => setTempSlotSelections(prev => ({ ...prev, [slot.slotIndex]: ingId }))}
                            className={`p-3 rounded-xl border text-left transition-all disabled:opacity-40 ${
                              selected
                                ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-black'
                                : isLight
                                ? 'bg-slate-50 border-slate-300'
                                : 'bg-slate-800 border-slate-700'
                            }`}
                          >
                            <div className="text-sm font-bold truncate">
                              {info.emoji} {info.name}
                            </div>
                            <div className="text-xs font-mono opacity-80">
                              {info.isAvailable ? `Stock: ${info.stock.toFixed(info.unit === 'und' ? 0 : 1)} ${info.unit}` : 'Agotado'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {activeProductForModal.servingOptions && activeProductForModal.servingOptions.length > 0 && (() => {
                const srvOpts = activeProductForModal.servingOptions;
                const cupOpts = buildCupSizeOptions(srvOpts);

                return (
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase text-slate-500">Presentación / Servido</p>
                  {cupOpts.length >= 2 && (
                    <ColorFigure
                      figureId="cupSizes"
                      raw={true}
                      hand={true}
                      brandHex={brandHex}
                      fitKey={`cups-${cupOpts.map(c => `${c.kind}-${c.shortLabel}`).join('_')}`}
                      data={{ options: cupOpts } satisfies CupSizesData}
                      weights={cupOpts.map(o => (o.id === tempServingSelection ? 1 : 0))}
                      onClick={e => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
                        const pickedIdx = Math.max(0, Math.min(cupOpts.length - 1, Math.floor(ratio * cupOpts.length)));
                        setTempServingSelection(cupOpts[pickedIdx].id);
                      }}
                      className="w-full h-24 cf-card-soft p-2 cursor-pointer"
                      ariaLabel="Selector visual de tamaños o presentaciones"
                    />
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {srvOpts.map(srv => {
                      const mult = getEffectiveBomMultiplier(srv);
                      return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => setTempServingSelection(srv.id)}
                        className={`p-3 rounded-xl border text-sm font-bold flex items-center justify-center gap-1 flex-wrap ${
                          tempServingSelection === srv.id
                            ? 'bg-orange-600 text-white border-orange-500'
                            : isLight
                            ? 'bg-slate-50 border-slate-300'
                            : 'bg-slate-800 border-slate-700'
                        }`}
                      >
                        <span>{getServingEmoji(srv.name, srv.visualKind)}</span>
                        <span>{srv.name}</span>
                        {mult !== 1 && (
                          <span className="text-xs px-1.5 py-0.2 rounded bg-black/15 font-mono font-black">
                            ×{mult}
                          </span>
                        )}
                        {srv.priceDelta ? ` (+S/${srv.priceDelta.toFixed(2)})` : ''}
                      </button>
                      );
                    })}
                  </div>
                </div>
                );
              })()}

              {variantPickingMod && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/40 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-600 dark:text-amber-300">
                    <span>Elige sabor para {variantPickingMod.label}</span>
                    <button type="button" onClick={() => setVariantPickingMod(null)}>
                      Cancelar
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(variantPickingMod.allowedIngredientIds || []).map(ingId => {
                      const info = getFlavorInfo(ingId);
                      return (
                        <button
                          key={ingId}
                          type="button"
                          disabled={!info.isAvailable}
                          onClick={() => handleSelectModifierVariant(variantPickingMod, ingId)}
                          className="p-2.5 rounded-xl border border-amber-400/50 bg-white dark:bg-slate-900 text-sm font-bold disabled:opacity-40"
                        >
                          {info.emoji} {info.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeProductForModal.quickModifiers.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-black uppercase text-amber-600 dark:text-amber-400">
                    Toppings & Exclusiones
                  </p>
                  <div className="space-y-2">
                    {activeProductForModal.quickModifiers.map(mod => {
                      const selected = tempModifiers.some(m => m.id === mod.id);
                      const variantMod = tempModifiers.find(m => m.id === mod.id);
                      const masterTop = mod.toppingMasterId
                        ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                        : toppingsMaster.find(t => t.name.toLowerCase() === mod.label.toLowerCase());
                      const isExclude = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';

                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => toggleModalModifier(mod)}
                          className={`w-full p-3.5 rounded-xl border flex items-center justify-between text-left ${
                            selected
                              ? isExclude
                                ? 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-200'
                                : 'bg-orange-500/20 border-orange-500 text-orange-700 dark:text-orange-200'
                              : isLight
                              ? 'bg-slate-50 border-slate-300'
                              : 'bg-slate-800 border-slate-700'
                          }`}
                        >
                          <div>
                            <p className="text-sm font-bold">
                              {isExclude ? `🚫 ${mod.label}` : variantMod?.label || mod.label}
                            </p>
                            <p className="text-xs font-mono opacity-80">
                              {isExclude
                                ? 'Exclusión'
                                : mod.priceDelta > 0
                                ? `+S/ ${mod.priceDelta.toFixed(2)}`
                                : 'Sin recargo'}
                            </p>
                          </div>
                          <span className="w-6 h-6 rounded-md border flex items-center justify-center font-black">
                            {selected ? '✓' : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-black uppercase text-slate-500 block mb-1">
                  Nota para barra (opcional)
                </label>
                <input
                  type="text"
                  value={tempItemNote}
                  onChange={e => setTempItemNote(e.target.value)}
                  placeholder="Ej. Poco hielo, bien dorado..."
                  className={`w-full h-11 px-3 rounded-xl border text-base ${
                    isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'
                  }`}
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2.5 safe-pb shrink-0">
              <button
                type="button"
                onClick={() => setActiveProductForModal(null)}
                className="flex-1 h-12 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmModalAdd}
                className="flex-[2] h-12 rounded-xl bg-orange-600 text-white font-black text-sm shadow-lg"
              >
                Añadir · S/{' '}
                {(
                  activeProductForModal.price +
                  tempModifiers.reduce((acc, m) => acc + m.priceDelta, 0) +
                  (activeProductForModal.servingOptions?.find(s => s.id === tempServingSelection)?.priceDelta || 0)
                ).toFixed(2)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* BOTTOM SHEET 2: MÉTODO DE PAGO                                    */}
      {/* ================================================================= */}
      {showPayMethodSheet && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center">
          <div
            className={`w-full max-w-lg rounded-t-3xl border-t p-4 space-y-4 safe-pb ${
              isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black">Método de Cobro</h3>
                <p className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  Total a cobrar: S/ {activeTable.total.toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayMethodSheet(false)}
                className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center font-bold"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { id: 'yape_plin' as const, label: 'YAPE / PLIN', cls: 'bg-purple-600', icon: <QrCode className="w-6 h-6" /> },
                { id: 'efectivo' as const, label: 'EFECTIVO', cls: 'bg-emerald-600', icon: <Banknote className="w-6 h-6" /> },
                { id: 'tarjeta' as const, label: 'TARJETA', cls: 'bg-blue-600', icon: <CreditCard className="w-6 h-6" /> },
                { id: 'mixto' as const, label: 'MIXTO', cls: 'bg-orange-600', icon: <Layers className="w-6 h-6" /> }
              ].map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setShowPayMethodSheet(false);
                    setCheckoutModalMethod(m.id);
                  }}
                  className={`h-20 rounded-2xl ${m.cls} text-white font-black text-sm flex flex-col items-center justify-center gap-1.5 shadow active:scale-95`}
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* BOTTOM SHEET 3: DESCARTABLE MANUAL                                */}
      {/* ================================================================= */}
      {showDisposablesSheet && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center">
          <div
            className={`w-full max-w-lg rounded-t-3xl border-t p-4 space-y-3.5 safe-pb ${
              isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black">Añadir Táper / Bolsa</h3>
              <button
                type="button"
                onClick={() => setShowDisposablesSheet(false)}
                className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 font-bold"
              >
                ✕
              </button>
            </div>
            <select
              value={selectedManualIngId || disposableOptions[0]?.id || ''}
              onChange={e => setSelectedManualIngId(e.target.value)}
              className={`w-full h-11 px-3 rounded-xl border text-base font-bold ${
                isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'
              }`}
            >
              {disposableOptions.map(disp => (
                <option key={disp.id} value={disp.id}>
                  {disp.name} (Stock: {disp.stock})
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-bold">Cantidad:</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setManualQty(q => Math.max(1, q - 1))}
                  className="w-11 h-11 rounded-xl bg-slate-200 dark:bg-slate-800 font-black"
                >
                  -
                </button>
                <span className="w-10 text-center text-base font-mono font-black">{manualQty}</span>
                <button
                  type="button"
                  onClick={() => setManualQty(q => q + 1)}
                  className="w-11 h-11 rounded-xl bg-slate-200 dark:bg-slate-800 font-black"
                >
                  +
                </button>
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-slate-500 block mb-1">Precio unitario (S/ 0.00 = cortesía)</label>
              <input
                type="number"
                step="0.10"
                value={manualPrice}
                onChange={e => setManualPrice(parseFloat(e.target.value) || 0)}
                className={`w-full h-11 px-3 rounded-xl border text-base font-mono font-bold ${
                  isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const target = disposableOptions.find(d => d.id === selectedManualIngId) || disposableOptions[0];
                if (!target) return;
                addManualDisposableToTable(activeTable.tableId, {
                  ingredientId: target.id,
                  name: target.name,
                  quantity: manualQty,
                  unitPrice: manualPrice
                });
                setShowDisposablesSheet(false);
              }}
              className="w-full h-12 rounded-xl bg-purple-600 text-white font-black text-sm"
            >
              Añadir a Comanda
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* BOTTOM SHEET 4: UNIR MESAS                                        */}
      {/* ================================================================= */}
      {showMergeSheet && (() => {
        const primaryObj = physicalUnmerged.find(t => t.tableId === mergePrimaryId) || physicalUnmerged[0];
        const secondaryCandidates = physicalUnmerged.filter(t => t.tableId !== primaryObj?.tableId);
        return (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center">
            <div
              className={`w-full max-w-lg max-h-[85vh] rounded-t-3xl border-t flex flex-col overflow-hidden safe-pb ${
                isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
              }`}
            >
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-lg font-black flex items-center gap-2">
                  <Link2 className="w-5 h-5 text-orange-500" />
                  <span>Unir Mesas</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowMergeSheet(false)}
                  className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 font-bold"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div>
                  <label className="text-xs font-black uppercase text-slate-500 block mb-1.5">
                    1. Mesa Principal
                  </label>
                  <select
                    value={primaryObj?.tableId || ''}
                    onChange={e => {
                      const next = e.target.value;
                      setMergePrimaryId(next);
                      setMergeSecondaryIds(prev => prev.filter(id => id !== next));
                    }}
                    className={`w-full h-11 px-3 rounded-xl border text-base font-bold ${
                      isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'
                    }`}
                  >
                    {physicalUnmerged.map(tbl => (
                      <option key={tbl.tableId} value={tbl.tableId}>
                        {tbl.tableName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-black uppercase text-slate-500 block mb-1.5">
                    2. Mesas a anexar
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {secondaryCandidates.map(tbl => {
                      const selected = mergeSecondaryIds.includes(tbl.tableId);
                      return (
                        <button
                          key={tbl.tableId}
                          type="button"
                          onClick={() =>
                            setMergeSecondaryIds(prev =>
                              prev.includes(tbl.tableId)
                                ? prev.filter(id => id !== tbl.tableId)
                                : [...prev, tbl.tableId]
                            )
                          }
                          className={`p-3 rounded-xl border text-sm font-black text-left ${
                            selected
                              ? 'bg-orange-600 text-white border-orange-500'
                              : isLight
                              ? 'bg-slate-50 border-slate-300'
                              : 'bg-slate-800 border-slate-700'
                          }`}
                        >
                          {tbl.tableName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowMergeSheet(false)}
                  className="flex-1 h-12 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!primaryObj || mergeSecondaryIds.length === 0}
                  onClick={() => {
                    if (primaryObj && mergeSecondaryIds.length > 0) {
                      mergeTables(primaryObj.tableId, mergeSecondaryIds);
                      setShowMergeSheet(false);
                      setStep('menu');
                    }
                  }}
                  className="flex-1 h-12 rounded-xl bg-orange-600 disabled:opacity-40 text-white font-black text-sm"
                >
                  Unir ({mergeSecondaryIds.length + 1})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modales operativos compartidos con POS */}
      <PosCheckoutModal
        isOpen={Boolean(checkoutModalMethod)}
        onClose={() => setCheckoutModalMethod(null)}
        table={activeTable}
        initialMethod={checkoutModalMethod || 'efectivo'}
        autoDisposablesCharge={autoDisposablesCharge}
        isLight={isLight}
        fiscalConfig={posFiscalConfig}
        currentUserRole={currentUser?.role}
        onConfirm={(method, options, openReceiptAfter, fiscalSelection) => {
          const isPartialSplit = Boolean(
            options.splitItemIds &&
              options.splitItemIds.length > 0 &&
              options.splitItemIds.length < activeTable.items.length
          );
          const createdOrder = checkoutAndCloseTable(activeTable.tableId, method, {
            ...options,
            igvRate: posFiscalConfig?.igvRate,
            taxRegime: posFiscalConfig?.taxRegime
          });
          setCheckoutModalMethod(null);
          try {
            confetti({ particleCount: 50, spread: 70, origin: { y: 0.85 } });
          } catch {
            // Ignorar error de confetti
          }

          const shouldEmitDoc = Boolean(fiscalSelection);
          const shouldShowTicket = openReceiptAfter || (fiscalSelection && fiscalSelection.docType !== '00');

          if (!shouldEmitDoc || !fiscalSelection) {
            if (openReceiptAfter) {
              setTicketModalState({ order: createdOrder, electronicDoc: null });
            } else if (!isPartialSplit) {
              setStep('tables');
            }
            return;
          }

          const isCourtesy = Boolean(fiscalSelection.isFreeCourtesy);
          const billingItems = createdOrder.items.map(it => ({
            description: it.name,
            quantity: it.quantity,
            unitPriceWithIgv: Number((it.itemTotal / Math.max(1, it.quantity)).toFixed(2)),
            lineTotalWithIgv: Number(it.itemTotal.toFixed(2)),
            taxAffectation: (isCourtesy ? '21' : productTaxMap.get(it.productId) || '10') as '10' | '20' | '30' | '21'
          }));
          if (Array.isArray(createdOrder.manualDisposables)) {
            createdOrder.manualDisposables.forEach(d => {
              if ((d.unitPrice || 0) > 0 && (d.quantity || 0) > 0) {
                billingItems.push({
                  description: d.name,
                  quantity: d.quantity,
                  unitPriceWithIgv: Number(d.unitPrice.toFixed(2)),
                  lineTotalWithIgv: Number((d.unitPrice * d.quantity).toFixed(2)),
                  taxAffectation: (isCourtesy ? '21' : '10') as '10' | '20' | '30' | '21'
                });
              }
            });
          }
          if ((createdOrder.disposablesCharged || 0) > 0) {
            const manualsAlready = (createdOrder.manualDisposables || []).reduce(
              (acc, d) => acc + (d.unitPrice || 0) * (d.quantity || 0),
              0
            );
            const autoDisp = Number(Math.max(0, (createdOrder.disposablesCharged || 0) - manualsAlready).toFixed(2));
            if (autoDisp > 0) {
              billingItems.push({
                description: 'Empaque / Descartables',
                quantity: 1,
                unitPriceWithIgv: autoDisp,
                lineTotalWithIgv: autoDisp,
                taxAffectation: (isCourtesy ? '21' : '10') as '10' | '20' | '30' | '21'
              });
            }
          }

          void (async () => {
            try {
              const res = await emitBillingDocumentApi({
                saleId: createdOrder.id,
                docType: fiscalSelection.docType,
                customer: fiscalSelection.customer,
                items: billingItems,
                discountAmount: createdOrder.discountAmount || 0,
                ...(fiscalSelection.dueDate ? { dueDate: fiscalSelection.dueDate } : {}),
                ...(fiscalSelection.observation ? { observation: fiscalSelection.observation } : {}),
                ...(fiscalSelection.purchaseOrderRef ? { purchaseOrderRef: fiscalSelection.purchaseOrderRef } : {}),
                ...(fiscalSelection.installments ? { installments: fiscalSelection.installments } : {}),
                ...(fiscalSelection.detraction ? { detraction: fiscalSelection.detraction } : {}),
                ...(fiscalSelection.retention ? { retention: fiscalSelection.retention } : {}),
                ...(fiscalSelection.prepayments ? { prepayments: fiscalSelection.prepayments } : {})
              });
              if (shouldShowTicket) {
                setTicketModalState({ order: createdOrder, electronicDoc: res.document });
              } else if (!isPartialSplit) {
                setStep('tables');
              }
            } catch (err: any) {
              setPosNotice(
                `Venta #${createdOrder.ticketNumber} cobrada, pero ocurrió un aviso al emitir comprobante: ${
                  err?.message || 'Error de emisión'
                }`
              );
              if (shouldShowTicket) {
                setTicketModalState({ order: createdOrder, electronicDoc: null });
              } else if (!isPartialSplit) {
                setStep('tables');
              }
            }
          })();
        }}
      />

      <PosVoidModal
        isOpen={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={voidTarget?.title || 'Confirmar Anulación'}
        hasSentToKitchen={Boolean(voidTarget?.hasSent)}
        isLight={isLight}
        onConfirm={(reason, registerAsWaste) => {
          if (!voidTarget) return;
          if (voidTarget.mode === 'all') {
            voidTableItemsWithReason(activeTable.tableId, 'all', reason, registerAsWaste);
          } else if (voidTarget.itemId) {
            voidTableItemsWithReason(activeTable.tableId, [voidTarget.itemId], reason, registerAsWaste);
          }
          setVoidTarget(null);
        }}
      />

      <PosTransferModal
        isOpen={showTransferModal}
        onClose={() => setShowTransferModal(false)}
        fromTable={activeTable}
        freeTables={tables.filter(
          t =>
            t.tableId !== activeTable.tableId &&
            !t.tableId.startsWith('llevar') &&
            !t.mergedParentId &&
            t.status === 'libre' &&
            t.items.length === 0
        )}
        isLight={isLight}
        onConfirm={toTableId => {
          transferTable(activeTable.tableId, toTableId);
          setShowTransferModal(false);
        }}
      />

      <PosTicketModal
        isOpen={Boolean(ticketModalState)}
        onClose={() => {
          const hadOrder = Boolean(ticketModalState?.order);
          setTicketModalState(null);
          if (hadOrder && activeTable.items.length === 0) {
            if (quickTakeoutTableId && activeTable.tableId === quickTakeoutTableId) {
              removeTakeoutTable(quickTakeoutTableId);
              setQuickTakeoutTableId(null);
            }
            setStep('tables');
          }
        }}
        companyConfig={companyConfig}
        order={ticketModalState?.order || null}
        tablePreview={activeTable}
        autoDisposablesCharge={autoDisposablesCharge}
        electronicDoc={ticketModalState?.electronicDoc || null}
        igvRate={posFiscalConfig?.igvRate ?? 0.18}
        taxRegime={posFiscalConfig?.taxRegime}
      />
    </div>
  );
};
