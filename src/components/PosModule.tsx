import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Plus, Sparkles, AlertTriangle,
  ArrowLeft, ChevronRight, X, Link2, Unlink, Search, ArrowRightLeft, Power
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useApp } from '../context/AppContext';
import type { Product, QuickModifier, OrderItem, OrderItemModifier, Combo, BomItem, SelectedFlavorSlot, SelectedServing, Order } from '../types';
import { ColorFigure } from './ui/ColorFigure';
import { SodaIcon } from './ui/SodaIcons';
import type { SodaTableData } from '../lib/colorfigures/figures';
import {
  PosCheckoutModal,
  PosVoidModal,
  PosTransferModal,
  PosTicketModal
} from './PosOperationalModals';
import {
  socket,
  fetchPosFiscalConfigApi,
  emitBillingDocumentApi,
  type PosFiscalConfigDto,
  type ElectronicDocumentDto
} from '../services/apiService';
import { PosCartSummaryPanel } from './pos/PosCartSummaryPanel';
import { PosProductCustomizeModal } from './pos/PosProductCustomizeModal';
import { PosMergeTablesModal } from './pos/PosMergeTablesModal';
import { NrusMonthlyLimitBanner } from './NrusMonthlyLimitBanner';
import { convertRecipeUnitToIngredientUnit } from '../lib/fifoEngine';

interface PosModuleProps {
  onNavigateToCash?: () => void;
}

export const PosModule: React.FC<PosModuleProps> = ({ onNavigateToCash }) => {
  const {
    menuConfig, ingredients, ingredientCategories, tables, tablesConfig, activeTableId, setActiveTableId,
    updateTableItems, addManualDisposableToTable, removeManualDisposableFromTable,
    sendTableToKitchen, checkoutAndCloseTable, voidTableItemsWithReason, transferTable, toggleProductActive,
    addTakeoutTable, removeTakeoutTable, mergeTables, unmergeTable, themeMode, brandHex, combos,
    toppingsMaster, companyConfig, activeCashShift, currentUser
  } = useApp();

  const isLight = themeMode !== 'dark';
  const canCheckout = !currentUser || currentUser.role === 'admin' || currentUser.role === 'master_tech' || currentUser.role === 'caja';
  const canVoidSent = !currentUser || currentUser.role === 'admin' || currentUser.role === 'master_tech' || currentUser.role === 'caja';
  const canOpenCash = !currentUser || currentUser.role === 'admin' || currentUser.role === 'master_tech' || currentUser.role === 'caja';
  const canManage86 = !currentUser || currentUser.role === 'admin' || currentUser.role === 'master_tech' || currentUser.role === 'caja' || currentUser.role === 'barra';
  const isCashOpen = Boolean(activeCashShift);
  const [posNotice, setPosNotice] = useState<string | null>(null);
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
  // Modo de visualización: 'tables' (Salón de mesas con tarjetas grandes) | 'order' (Toma de pedidos en mesa)
  const [posViewMode, setPosViewMode] = useState<'tables' | 'order'>('tables');
  const [quickTakeoutTableId, setQuickTakeoutTableId] = useState<string | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'all' | 'salon' | 'terraza' | 'barra' | 'llevar'>('all');
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [showMode86, setShowMode86] = useState<boolean>(false);
  // Modal de unión de mesas
  const [showMergeModal, setShowMergeModal] = useState<boolean>(false);
  const [mergePrimaryId, setMergePrimaryId] = useState<string>('');
  const [mergeSecondaryIds, setMergeSecondaryIds] = useState<string[]>([]);
  // Modales operativos (cobro, anulación, traslado, ticket 80mm)
  const [checkoutModalMethod, setCheckoutModalMethod] = useState<'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto' | null>(null);
  const [voidTarget, setVoidTarget] = useState<{ mode: 'item' | 'all'; itemId?: string; title: string; hasSent: boolean } | null>(null);
  const [showTransferModal, setShowTransferModal] = useState<boolean>(false);
  const [ticketModalState, setTicketModalState] = useState<{
    order: Order | null;
    electronicDoc?: ElectronicDocumentDto | null;
  } | null>(null);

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

  const activeTable = tables.find(t => t.tableId === activeTableId) || tables[0] || {
    tableId: 'default',
    tableName: 'Mesa General',
    status: 'libre',
    items: [],
    enableDisposables: false,
    manualDisposables: [],
    total: 0
  };
  const [selectedLineId, setSelectedLineId] = useState<string>(menuConfig.lines[0]?.id || '');

  // Sincronizar automáticamente la línea seleccionada cuando se cargan las líneas desde SQLite
  useEffect(() => {
    if (menuConfig.lines.length > 0) {
      if (!selectedLineId || (!menuConfig.lines.some(l => l.id === selectedLineId) && selectedLineId !== 'combos')) {
        setSelectedLineId(menuConfig.lines[0].id);
      }
    }
  }, [menuConfig.lines, selectedLineId]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [activeProductForModal, setActiveProductForModal] = useState<Product | null>(null);
  const [tempModifiers, setTempModifiers] = useState<(QuickModifier & { selectedVariantIngredientId?: string; selectedVariantName?: string })[]>([]);
  const [tempSlotSelections, setTempSlotSelections] = useState<Record<number, string>>({});
  const [tempServingSelection, setTempServingSelection] = useState<string>('');
  const [tempItemNote, setTempItemNote] = useState<string>('');
  const [variantPickingMod, setVariantPickingMod] = useState<QuickModifier | null>(null);
  const [mobileTab, setMobileTab] = useState<'menu' | 'comanda'>('menu');
  const [showManualDisposablesModal, setShowManualDisposablesModal] = useState<boolean>(false);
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

  const disposableOptions = ingredients.filter(i => i.itemType === 'descartable');
  const [selectedManualIngId, setSelectedManualIngId] = useState<string>(disposableOptions[0]?.id || '');
  const [manualQty, setManualQty] = useState<number>(1);
  const [manualPrice, setManualPrice] = useState<number>(0.00);

  // Cálculo en vivo del costo real de descartables automáticos según BOM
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

  const autoDisposablesCharge = autoDisposablesCost > 1.50
    ? autoDisposablesCost
    : (activeTable.enableDisposables && activeTable.items.length > 0 ? 1.00 : 0);

  const activeLine = menuConfig.lines.find(l => l.id === selectedLineId) || menuConfig.lines[0];
  const rawProducts = selectedCategoryId === 'all'
    ? (activeLine ? activeLine.categories.flatMap(c => c.products) : [])
    : (activeLine ? activeLine.categories.find(c => c.id === selectedCategoryId)?.products || [] : []);

  // En el POS de salón/mesas NO deben salir subrecetas de producción (SUB-xxx / recipeType==='base') ni recetas inactivas/pausadas (salvo en Modo 86)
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

  const allProducts = useMemo(() => {
    return menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products));
  }, [menuConfig]);

  // Comprobación de stock teórico para recetas e insumos (Alerta informativa sin bloqueo de venta)
  const getProductStockAlert = (product: Product): { isLow: boolean; missingDetails: string[] } => {
    const missing: string[] = [];
    if (!product.recipeBom || product.recipeBom.length === 0) {
      return { isLow: false, missingDetails: [] };
    }

    product.recipeBom.forEach(bom => {
      const ing = ingredients.find(i => i.id === bom.ingredientId);
      if (!ing) return;
      if (ing.stock < bom.quantity || ing.stock <= 0) {
        missing.push(`${ing.name} (${ing.stock} ${ing.unit})`);
      }
    });

    return {
      isLow: missing.length > 0,
      missingDetails: missing
    };
  };

  const getComboStockAlert = (combo: Combo): { isLow: boolean; missingDetails: string[] } => {
    const missing: string[] = [];
    combo.items.forEach(ci => {
      const prod = allProducts.find(p => p.id === ci.productId);
      if (prod) {
        const alertInfo = getProductStockAlert(prod);
        if (alertInfo.isLow) {
          missing.push(...alertInfo.missingDetails);
        }
      }
    });
    const uniqueMissing = Array.from(new Set(missing));
    return {
      isLow: uniqueMissing.length > 0,
      missingDetails: uniqueMissing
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

    let newItems: OrderItem[];
    if (existingIndex >= 0) {
      newItems = activeTable.items.map((item, idx) => {
        if (idx === existingIndex) {
          const newQty = item.quantity + 1;
          return {
            ...item,
            quantity: newQty,
            itemTotal: Number((newQty * item.price).toFixed(2))
          };
        }
        return item;
      });
    } else {
      const newComboItem: OrderItem = {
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
      };
      newItems = [...activeTable.items, newComboItem];
    }

    updateTableItems(
      activeTable.tableId,
      newItems,
      activeTable.enableDisposables,
      activeTable.customerName,
      activeTable.manualDisposables
    );
  };

  const getFlavorInfo = (ingredientId: string, requiredQuantity: number = 0.001, requiredUnit?: string) => {
    const ing = ingredients.find(i => i.id === ingredientId);
    const cat = ing?.category ? ingredientCategories.find(c => c.id === ing.category || c.name === ing.category) : null;
    const emoji = ing?.icon || cat?.icon || '📦';
    const convertedRequired = convertRecipeUnitToIngredientUnit(
      requiredQuantity,
      requiredUnit || ing?.unit,
      ing?.unit,
      ing?.densityKgPerL
    );
    return {
      ing,
      id: ingredientId,
      name: ing?.name || ingredientId,
      fullName: ing?.name || ingredientId,
      emoji,
      stock: ing?.stock || 0,
      unit: ing?.unit || 'und',
      cost: ing?.costPerUnit || 0,
      isAvailable: (ing?.stock || 0) >= Math.max(convertedRequired, 0.001)
    };
  };

  const addItemToActiveTable = (
    product: Product,
    modifiers: (QuickModifier & { selectedVariantIngredientId?: string; selectedVariantName?: string })[],
    selectedSlots?: SelectedFlavorSlot[],
    selectedServing?: SelectedServing,
    itemNotes?: string
  ) => {
    const modTotal = modifiers.reduce((acc, m) => acc + m.priceDelta, 0);
    const servingDelta = selectedServing?.priceDelta || 0;
    const unitPrice = product.price + modTotal + servingDelta;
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

    // Buscar si ya existe un ítem idéntico (incluyendo nota libre) y con kitchenStatus === 'pendiente'
    const existingIndex = activeTable.items.findIndex(item => {
      if (item.productId !== product.id) return false;
      if (item.kitchenStatus !== 'pendiente') return false;
      if ((item.notes || '') !== (cleanNote || '')) return false;
      const itemModKey = (item.selectedModifiers || []).map(m => `${m.id}:${m.selectedVariantIngredientId || ''}`).sort().join(',');
      const itemSlotsKey = (item.selectedSlots || []).map(s => `${s.slotIndex}:${s.ingredientId}`).sort().join(',');
      const itemServingKey = item.selectedServing?.id || '';
      return itemModKey === modKey && itemSlotsKey === slotsKey && itemServingKey === servingKey;
    });

    let newItems: OrderItem[];

    if (existingIndex >= 0) {
      newItems = activeTable.items.map((item, idx) => {
        if (idx === existingIndex) {
          const newQty = item.quantity + 1;
          return {
            ...item,
            quantity: newQty,
            itemTotal: Number((newQty * item.price).toFixed(2))
          };
        }
        return item;
      });
    } else {
      const newItem: OrderItem = {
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
      };
      newItems = [...activeTable.items, newItem];
    }

    updateTableItems(activeTable.tableId, newItems, activeTable.enableDisposables, activeTable.customerName, activeTable.manualDisposables);
  };

  const handleFastAdd = (product: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    if (product.isActive === false) return;
    if (product.flavorSlots && product.flavorSlots.length > 0) {
      handleOpenModifiers(product);
    } else {
      addItemToActiveTable(product, []);
    }
  };

  const handleOpenModifiers = (product: Product) => {
    setActiveProductForModal(product);
    setTempModifiers([]);
    setTempItemNote('');
    setVariantPickingMod(null);

    // Inicializar slots de opciones y variantes
    const initialSlots: Record<number, string> = {};
    if (product.flavorSlots) {
      product.flavorSlots.forEach(slot => {
        let allowed: string[] = [];
        if (slot.allowedIngredientIds && slot.allowedIngredientIds.length > 0) {
          allowed = slot.allowedIngredientIds;
        } else if (slot.category && slot.category !== 'todas') {
          allowed = ingredients.filter(i => i.category === slot.category).map(i => i.id);
        } else {
          allowed = ingredients.map(i => i.id);
        }

        const firstAvail = allowed.find(id => {
          const ing = ingredients.find(i => i.id === id);
          return ing && ing.stock >= (slot.quantity || 0.05);
        }) || allowed[0] || '';

        if (firstAvail) {
          initialSlots[slot.slotIndex] = firstAvail;
        }
      });
    }
    setTempSlotSelections(initialSlots);

    // Inicializar opción de presentación
    if (product.servingOptions && product.servingOptions.length > 0) {
      setTempServingSelection(product.servingOptions[0].id);
    } else {
      setTempServingSelection('');
    }
  };

  const toggleModalModifier = (mod: QuickModifier) => {
    const masterTop = mod.toppingMasterId
      ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
      : toppingsMaster.find(t => t.name.toLowerCase() === mod.label.toLowerCase());

    const hasVariants = Boolean(mod.hasVariants || masterTop?.hasVariants);

    // Si el modificador tiene variantes de sabor (ej. + Bola de Helado), abrir selector de sabor
    if (hasVariants) {
      // Si ya estaba seleccionado, al presionar de nuevo se desmarca
      const alreadySelected = tempModifiers.some(m => m.id === mod.id);
      if (alreadySelected && variantPickingMod?.id !== mod.id) {
        setTempModifiers(prev => prev.filter(m => m.id !== mod.id));
        setVariantPickingMod(null);
        return;
      }

      let allowedIngredientIds = mod.allowedIngredientIds || masterTop?.allowedIngredientIds;
      if (!allowedIngredientIds || allowedIngredientIds.length === 0) {
        const targetCategory = mod.variantCategory || masterTop?.variantCategory || masterTop?.category;
        if (targetCategory && targetCategory !== 'todas') {
          allowedIngredientIds = ingredients.filter(i => i.category === targetCategory).map(i => i.id);
        } else {
          allowedIngredientIds = ingredients.map(i => i.id);
        }
      }

      setVariantPickingMod({
        ...mod,
        hasVariants: true,
        allowedIngredientIds
      });
      return;
    }

    if (tempModifiers.some(m => m.id === mod.id)) {
      setTempModifiers(prev => prev.filter(m => m.id !== mod.id));
    } else {
      setTempModifiers(prev => [...prev, mod]);
    }
  };

  const handleSelectModifierVariant = (mod: QuickModifier, variantIngId: string) => {
    const info = getFlavorInfo(variantIngId);
    const existingIndex = tempModifiers.findIndex(m => m.id === mod.id);

    const updatedMod = {
      ...mod,
      label: `+ ${mod.label.replace(/^\+\s*/, '')} (${info.name})`,
      selectedVariantIngredientId: variantIngId,
      selectedVariantName: info.name
    };

    if (existingIndex >= 0) {
      setTempModifiers(prev => prev.map((m, idx) => idx === existingIndex ? updatedMod : m));
    } else {
      setTempModifiers(prev => [...prev, updatedMod]);
    }
    setVariantPickingMod(null);
  };

  const confirmModalAdd = () => {
    if (!activeProductForModal) return;

    // Validar que todos los slots requeridos tengan un sabor seleccionado
    if (activeProductForModal.flavorSlots) {
      for (const slot of activeProductForModal.flavorSlots) {
        if (slot.required && !tempSlotSelections[slot.slotIndex]) {
          alert(`Por favor selecciona el sabor para ${slot.label}.`);
          return;
        }
      }
    }

    // Construir lista de slots formateados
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

    // Construir serving seleccionado
    let selectedServingObj: SelectedServing | undefined;
    if (activeProductForModal.servingOptions && tempServingSelection) {
      const foundServing = activeProductForModal.servingOptions.find(s => s.id === tempServingSelection);
      if (foundServing) {
        selectedServingObj = {
          id: foundServing.id,
          name: foundServing.name,
          ingredientId: foundServing.ingredientId,
          disposables: foundServing.disposables,
          priceDelta: foundServing.priceDelta,
          bomMultiplier: foundServing.bomMultiplier,
          visualKind: foundServing.visualKind
        };
      }
    }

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

    // Si se intenta reducir a 0 un ítem ya enviado o servido, exigir motivo / merma (solo Caja o Admin)
    if (delta < 0 && targetItem.quantity + delta <= 0 && (targetItem.kitchenStatus === 'en_preparacion' || targetItem.kitchenStatus === 'entregado')) {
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

    // Si el ítem ya fue servido/entregado y se le quiere sumar (+1), no mutar la línea entregada
    // sino crear una nueva línea como 'pendiente' para enviarse a barra
    if (targetItem.kitchenStatus === 'entregado' && delta > 0) {
      const newLine: OrderItem = {
        ...targetItem,
        id: `${targetItem.productId}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        quantity: delta,
        itemTotal: Number((delta * targetItem.price).toFixed(2)),
        kitchenStatus: 'pendiente'
      };
      updateTableItems(activeTable.tableId, [...activeTable.items, newLine], activeTable.enableDisposables, activeTable.customerName, activeTable.manualDisposables);
      return;
    }

    const updated = activeTable.items.map(item => {
      if (item.id === cartItemId) {
        const newQty = item.quantity + delta;
        return newQty > 0 ? { ...item, quantity: newQty, itemTotal: Number((newQty * item.price).toFixed(2)) } : null;
      }
      return item;
    }).filter(Boolean) as OrderItem[];

    updateTableItems(activeTable.tableId, updated, activeTable.enableDisposables, activeTable.customerName, activeTable.manualDisposables);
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
    const updated = activeTable.items.filter(i => i.id !== cartItemId);
    updateTableItems(activeTable.tableId, updated, activeTable.enableDisposables, activeTable.customerName, activeTable.manualDisposables);
  };

  const clearActiveTable = () => {
    const hasSentItems = activeTable.items.some(
      it => it.kitchenStatus === 'en_preparacion' || it.kitchenStatus === 'entregado'
    );
    if (hasSentItems && !canVoidSent) {
      setPosNotice('Solo Caja o Admin puede anular una comanda con ítems ya enviados a barra.');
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
    const tableIdSnap = activeTable.tableId;
    const itemsSnap = activeTable.items;
    const dispSnap = activeTable.enableDisposables;
    const manualSnap = activeTable.manualDisposables;
    customerDebounceRef.current = setTimeout(() => {
      updateTableItems(tableIdSnap, itemsSnap, dispSnap, value, manualSnap);
    }, 400);
  };

  const handleToggleDisposables = () => {
    updateTableItems(activeTable.tableId, activeTable.items, !activeTable.enableDisposables, activeTable.customerName, activeTable.manualDisposables);
  };

  const handleAddManualDisposable = () => {
    const target = disposableOptions.find(d => d.id === selectedManualIngId) || disposableOptions[0];
    if (!target) return;
    addManualDisposableToTable(activeTable.tableId, {
      ingredientId: target.id,
      name: target.name,
      quantity: manualQty,
      unitPrice: manualPrice
    });
    setShowManualDisposablesModal(false);
    setManualQty(1);
    setManualPrice(0.00);
  };

  const handleSendToKitchen = () => {
    if (!isCashOpen) {
      setPosNotice('Caja cerrada: abre un turno de caja antes de emitir órdenes a barra.');
      return;
    }
    if (activeTable.items.length === 0) return;
    sendTableToKitchen(activeTable.tableId);
    // Retorno automático al salón de mesas tras enviar la comanda
    setPosViewMode('tables');
  };

  // Ítems pendientes que aún no han sido enviados a barra (kitchenStatus === 'pendiente' o undefined)
  const unsentItemsCount = activeTable.items.filter(i => !i.kitchenStatus || i.kitchenStatus === 'pendiente').length;
  // El botón solo se activa si hay productos pendientes de envío y existe un turno de caja abierto
  const canSendToKitchen = unsentItemsCount > 0 && isCashOpen;
  return (
    <div className={'flex-1 flex flex-col h-full overflow-hidden min-h-0 ' + (isLight ? 'bg-slate-100 text-slate-900 font-sans' : 'bg-slate-950 text-slate-100')}>
      
      {/* ========================================================================= */}
      {/* MODO 1: MAPA GENERAL DE MESAS EN TARJETAS GRANDES */}
      {/* ========================================================================= */}
      {posViewMode === 'tables' && (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6 animate-in fade-in">
          {/* Header y Métricas Rápidas del Salón */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-mono uppercase tracking-wider text-orange-500 font-bold">
                  Piso de Ventas & Salón
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {tables.filter(t => t.status === 'libre' && !t.mergedParentId).length} Libres
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                  {tables.filter(t => t.status === 'en_preparacion').length} En Barra
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                  {tables.filter(t => t.status === 'por_cobrar').length} Por Cobrar
                </span>
                {canOpenCash && onNavigateToCash ? (
                  <button
                    type="button"
                    onClick={onNavigateToCash}
                    title="Ir a Historial de Ventas & Caja Z para abrir o gestionar turno"
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer active:scale-95 ${
                      activeCashShift
                        ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border-amber-500/40'
                    }`}
                  >
                    {activeCashShift ? `🟢 Caja Abierta (S/ ${activeCashShift.openingCash.toFixed(0)})` : '🟠 Sin turno de caja → Abrir'}
                  </button>
                ) : (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    activeCashShift
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  }`}>
                    {activeCashShift ? `🟢 Caja Abierta (S/ ${activeCashShift.openingCash.toFixed(0)})` : '🟠 Sin turno de caja'}
                  </span>
                )}
                {posFiscalConfig?.taxRegime === 'NRUS' && (
                  <NrusMonthlyLimitBanner isLight={isLight} compact />
                )}
              </div>
              <h2 className={`text-2xl font-black mt-1 flex items-center gap-2.5 ${
                isLight ? 'text-slate-900' : 'text-white'
              }`}>
                <SodaIcon name="table" size={26} />
                <span>Salón de Mesas & Barra</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Selecciona una mesa para tomar comanda, consultar consumos o gestionar el cobro inmediato.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
              {(() => {
                const physicalUnmerged = tables.filter(
                  t => !t.tableId.startsWith('llevar') && !t.mergedParentId
                );
                const canMerge = physicalUnmerged.length >= 2;
                return (
                  <button
                    type="button"
                    disabled={!canMerge}
                    onClick={() => {
                      const first = physicalUnmerged[0]?.tableId || '';
                      setMergePrimaryId(first);
                      setMergeSecondaryIds([]);
                      setShowMergeModal(true);
                    }}
                    className={`px-3.5 sm:px-4 py-2.5 rounded-2xl border font-black text-xs flex items-center justify-center gap-2 whitespace-nowrap active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isLight
                        ? 'bg-white hover:bg-orange-50 text-orange-700 border-orange-300 shadow-sm'
                        : 'bg-slate-900 hover:bg-orange-500/10 text-orange-300 border-orange-500/40'
                    }`}
                  >
                    <Link2 className="w-4 h-4 stroke-[2.5] shrink-0" />
                    <span>Unir Mesas</span>
                  </button>
                );
              })()}

              {canCheckout && (
                <button
                  type="button"
                  disabled={!isCashOpen}
                  title={!isCashOpen ? 'Abre un turno de caja para cobrar en venta rápida' : 'Abrir catálogo directo y cobrar en 1 paso sin crear mesa en salón'}
                  onClick={() => {
                    if (!isCashOpen) return;
                    const newTableId = addTakeoutTable();
                    setQuickTakeoutTableId(newTableId);
                    setActiveTableId(newTableId);
                    setPosViewMode('order');
                  }}
                  className="px-3.5 sm:px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 whitespace-nowrap active:scale-95 transition-all cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Venta Rápida (Para Llevar)</span>
                </button>
              )}

              <button
                type="button"
                disabled={!isCashOpen}
                title={!isCashOpen ? 'Abre un turno de caja para emitir nuevos pedidos' : 'Crear pedido para llevar'}
                onClick={() => {
                  if (!isCashOpen) return;
                  const newTableId = addTakeoutTable();
                  setQuickTakeoutTableId(null);
                  setActiveTableId(newTableId);
                  setPosViewMode('order');
                }}
                className="px-3.5 sm:px-4 py-2.5 rounded-2xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs shadow-lg shadow-cyan-600/20 flex items-center justify-center gap-2 whitespace-nowrap active:scale-95 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3] shrink-0" />
                <span>Nuevo Pedido Para Llevar</span>
              </button>
            </div>
          </div>

          {!isCashOpen && (
            <div
              className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                isLight
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-amber-950/35 border-amber-500/40 text-amber-200'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>
                  {canOpenCash
                    ? 'Caja cerrada: abre un turno de caja antes de enviar comandas a barra o registrar cobros.'
                    : 'Caja cerrada: solicita a Caja o Administración abrir el turno para emitir pedidos.'}
                </span>
              </div>
              {canOpenCash && onNavigateToCash && (
                <button
                  type="button"
                  onClick={onNavigateToCash}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs whitespace-nowrap cursor-pointer shadow-sm self-start sm:self-auto"
                >
                  Abrir Turno de Caja
                </button>
              )}
            </div>
          )}

          {/* Filtro rápido por Zona / Canal */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all' as const, label: 'Todas las Zonas' },
              { id: 'salon' as const, label: '🍽️ Salón' },
              { id: 'terraza' as const, label: '🌿 Terraza' },
              { id: 'barra' as const, label: '🥤 Barra' },
              { id: 'llevar' as const, label: '🛍️ Para Llevar' }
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
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    zoneFilter === z.id
                      ? 'bg-orange-600 text-white border-orange-500 shadow-sm'
                      : isLight
                      ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300'
                  }`}
                >
                  {z.label} ({count})
                </button>
              );
            })}
          </div>

          {/* Cuadrícula de Tarjetas Grandes de Mesas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5">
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
              const isTaking = tbl.status === 'en_toma' || (!isFree && !inKitchen && !toPay);
              const isTakeout = tbl.tableId.startsWith('llevar');
              const isMergedChild = Boolean(tbl.mergedParentId);
              const isMergedPrimary = Boolean(tbl.mergedChildren && tbl.mergedChildren.length > 0);
              const parentTable = isMergedChild
                ? tables.find(t => t.tableId === tbl.mergedParentId)
                : undefined;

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

              // Estilos y badges según estado
              let borderStyle = isLight ? 'border-slate-300 hover:border-emerald-500' : 'border-slate-800 hover:border-emerald-500';
              let badgeBg = isLight ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
              let statusLabel = 'Libre';

              if (isMergedChild) {
                borderStyle = isLight
                  ? 'border-dashed border-orange-300 bg-orange-50/40 hover:border-orange-500 opacity-85'
                  : 'border-dashed border-orange-500/40 bg-slate-900/50 hover:border-orange-400 opacity-85';
                badgeBg = isLight
                  ? 'bg-orange-100 text-orange-800 border-orange-300'
                  : 'bg-orange-500/20 text-orange-300 border-orange-500/30';
                statusLabel = 'Unida';
              } else if (inKitchen) {
                borderStyle = 'border-cyan-500 ring-2 ring-cyan-500/20 shadow-cyan-500/10 shadow-lg';
                badgeBg = isLight ? 'bg-cyan-100 text-cyan-800 border-cyan-300' : 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
                statusLabel = 'En Preparación';
              } else if (toPay) {
                borderStyle = 'border-purple-500 ring-2 ring-purple-500/20 shadow-purple-500/10 shadow-lg';
                badgeBg = isLight ? 'bg-purple-100 text-purple-800 border-purple-300' : 'bg-purple-500/20 text-purple-400 border-purple-500/30';
                statusLabel = 'Por Cobrar';
              } else if (isTaking) {
                borderStyle = 'border-amber-500 ring-2 ring-amber-500/20 shadow-amber-500/10 shadow-lg';
                badgeBg = isLight ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-amber-500/20 text-amber-400 border-amber-500/30';
                statusLabel = 'En Toma';
              }

              return (
                <div
                  key={tbl.tableId}
                  onClick={() => {
                    if (isMergedChild && tbl.mergedParentId) {
                      setActiveTableId(tbl.mergedParentId);
                      setPosViewMode('order');
                      return;
                    }
                    setActiveTableId(tbl.tableId);
                    setPosViewMode('order');
                  }}
                  className={`rounded-3xl border p-5 sm:p-6 flex flex-col justify-between shadow-sm hover:shadow-xl transition-all cursor-pointer group relative ${
                    isLight ? 'bg-white' : 'bg-slate-900/95'
                  } ${borderStyle}`}
                >
                  {/* Cabecera de la Tarjeta */}
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                          isMergedChild
                            ? 'bg-orange-400'
                            : inKitchen
                            ? 'bg-cyan-400 animate-pulse'
                            : toPay
                            ? 'bg-purple-400'
                            : isFree
                            ? 'bg-emerald-500'
                            : 'bg-amber-400'
                        }`} />
                        <h3 className={`text-lg font-black group-hover:text-orange-500 transition-colors truncate ${
                          isLight ? 'text-slate-900' : 'text-white'
                        }`} title={tbl.tableName}>
                          {tbl.tableName}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full font-bold border ${badgeBg}`}>
                          {statusLabel}
                        </span>
                        {isTakeout && tbl.tableId !== 'llevar' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeTakeoutTable(tbl.tableId);
                            }}
                            className="p-1 rounded-full text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-all"
                            title="Eliminar este pedido para llevar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Subtítulo o nombre de cliente / unión */}
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-3.5 flex items-center justify-between gap-2 flex-wrap">
                      {isMergedChild ? (
                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                          isLight ? 'bg-orange-100 text-orange-800 border-orange-300' : 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                        }`}>
                          <Link2 className="w-3 h-3" />
                          <span>Unida a {parentTable?.tableName || 'Principal'}</span>
                        </span>
                      ) : (
                        <span>{tbl.customerName ? `Cliente: ${tbl.customerName}` : isTakeout ? 'Para Llevar / Empaque' : 'Servicio en Salón'}</span>
                      )}

                      {isMergedPrimary && (
                        <div className="flex items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                            isLight ? 'bg-orange-100 text-orange-800 border-orange-300' : 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                          }`}>
                            <Link2 className="w-3 h-3" />
                            <span>{(tbl.mergedChildren?.length || 0) + 1} unidas</span>
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              unmergeTable(tbl.tableId);
                            }}
                            className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border transition-all cursor-pointer ${
                              isLight
                                ? 'bg-white hover:bg-rose-50 text-rose-700 border-rose-300'
                                : 'bg-slate-800 hover:bg-rose-500/20 text-rose-300 border-rose-500/40'
                            }`}
                            title="Separar estas mesas inmediatamente"
                          >
                            <Unlink className="w-3 h-3" />
                            <span>Separar</span>
                          </button>
                        </div>
                      )}

                      {!isMergedChild && tbl.items.length > 0 && (
                        <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          {tbl.items.length} {tbl.items.length === 1 ? 'producto' : 'productos'}
                        </span>
                      )}
                    </div>

                    {/* Ilustración Isométrica Colorfigures de la Mesa / Pedido */}
                    <div
                      className={`rounded-2xl border px-2 py-1.5 mb-3 flex items-center justify-center ${
                        isLight ? 'bg-slate-50/80 border-slate-200' : 'bg-slate-950/50 border-slate-800/80'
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
                        className="w-full h-24"
                        ariaLabel={`Estado visual de ${tbl.tableName}`}
                      />
                    </div>

                    {/* Resumen de ítems si tiene comanda activa */}
                    {isMergedChild ? (
                      <div className={`px-3 py-2 rounded-2xl border border-dashed text-center text-xs mb-3 ${
                        isLight ? 'bg-orange-50/70 border-orange-200 text-orange-800' : 'bg-orange-500/10 border-orange-500/30 text-orange-300'
                      }`}>
                        <span className="font-bold">Cuenta consolidada</span>
                        <p className="text-[10px] opacity-80 mt-0.5">Se separará automáticamente al liberar o cobrar</p>
                      </div>
                    ) : tbl.items.length > 0 ? (
                      <div className={`p-3 rounded-2xl border text-xs mb-3 space-y-1.5 ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                      }`}>
                        {tbl.items.slice(0, 4).map((item, idx) => (
                          <div key={idx} className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                            <span className="truncate pr-1">
                              <strong className="text-orange-500 font-mono">{item.quantity}x</strong> {item.name}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-slate-500">
                              S/ {item.itemTotal.toFixed(2)}
                            </span>
                          </div>
                        ))}
                        {tbl.items.length > 4 && (
                          <div className="text-[10px] text-slate-500 font-bold italic pt-1 text-center">
                            + {tbl.items.length - 4} productos más...
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className={`px-3 py-2 rounded-2xl border border-dashed text-center text-xs text-slate-400 mb-3 ${
                        isLight ? 'bg-slate-50/70 border-slate-200' : 'bg-slate-950/40 border-slate-800/70'
                      }`}>
                        <span className="font-semibold text-slate-600 dark:text-slate-300">Mesa disponible para comanda</span>
                        <p className="text-[10px] text-slate-400 mt-0.5">Toca para abrir y tomar pedido</p>
                      </div>
                    )}
                  </div>

                  {/* Pie de la Tarjeta con Total y Acción directa */}
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80">
                    {isMergedChild ? (
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-400">Anexada</span>
                        <div className="flex items-center gap-1 text-xs font-black text-orange-600 dark:text-orange-400 group-hover:translate-x-1 transition-transform">
                          <span>Ir a {parentTable?.tableName || 'Principal'}</span>
                          <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                        </div>
                      </div>
                    ) : tbl.items.length > 0 ? (
                      <div className="flex items-baseline justify-between">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Acumulado:</span>
                          <span className={`text-2xl font-mono font-black ${
                            isLight ? 'text-emerald-700' : 'text-emerald-400'
                          }`}>
                            S/ {tbl.total.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-xs font-black text-orange-600 dark:text-orange-400 group-hover:translate-x-1 transition-transform">
                          <span>Modificar</span>
                          <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-400">Sin consumos</span>
                        <div className="flex items-center gap-1 text-xs font-black text-emerald-600 dark:text-emerald-400 group-hover:translate-x-1 transition-transform">
                          <span>Tomar Pedido</span>
                          <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODO 2: TOMA DE PEDIDOS (CATÁLOGO + COMANDA LATERAL) */}
      {/* ========================================================================= */}
      {posViewMode === 'order' && (
        <div className="flex-1 flex flex-col h-full overflow-hidden min-h-0 animate-in fade-in">
          {/* Barra Superior de Navegación: Botón Regresar a Mesas + Estado de Mesa Activa */}
          <div className={'px-3 py-2 border-b flex items-center justify-between gap-2 ' + (isLight ? 'bg-white border-slate-300' : 'bg-slate-900/90 border-slate-800')}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (quickTakeoutTableId && activeTable.tableId === quickTakeoutTableId && activeTable.items.length === 0) {
                    removeTakeoutTable(quickTakeoutTableId);
                  }
                  setQuickTakeoutTableId(null);
                  setPosViewMode('tables');
                }}
                className={`px-3.5 py-1.5 rounded-xl border font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
                  isLight
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-sm'
                    : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-700'
                }`}
              >
                <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
                <span>← Volver a Salón de Mesas</span>
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-xs font-black px-3 py-1 rounded-xl border ${
                  isLight ? 'bg-orange-50 border-orange-200 text-orange-800' : 'bg-orange-500/10 border-orange-500/20 text-orange-400'
                }`}>
                  Mesa: {activeTable.tableName}
                </span>
                {activeTable.mergedChildren && activeTable.mergedChildren.length > 0 && (
                  <button
                    type="button"
                    onClick={() => unmergeTable(activeTable.tableId)}
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-xl border inline-flex items-center gap-1 transition-all cursor-pointer ${
                      isLight
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300'
                        : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/30'
                    }`}
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>Separar mesas</span>
                  </button>
                )}
                <span className={`text-xs font-mono font-black ${
                  activeTable.total > 0 ? (isLight ? 'text-emerald-700' : 'text-emerald-400') : 'text-slate-400'
                }`}>
                  Total: S/ {activeTable.total.toFixed(2)}
                </span>
                {activeTable.items.length > 0 && !activeTable.mergedChildren?.length && !activeTable.tableId.startsWith('llevar') && (
                  <button
                    type="button"
                    onClick={() => setShowTransferModal(true)}
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-xl border inline-flex items-center gap-1 transition-all cursor-pointer ${
                      isLight
                        ? 'bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-orange-700 border-slate-300'
                        : 'bg-slate-800 hover:bg-orange-500/20 text-slate-300 hover:text-orange-300 border-slate-700'
                    }`}
                    title="Mover toda la cuenta a otra mesa libre"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Cambiar Mesa</span>
                  </button>
                )}
              </div>
            </div>

            {/* Badge de Estado en barra */}
            <div className="flex items-center gap-2">
              <span className={`text-[11px] font-mono uppercase px-2.5 py-1 rounded-xl font-bold border ${
                activeTable.status === 'en_preparacion'
                  ? (isLight ? 'bg-cyan-100 text-cyan-800 border-cyan-300' : 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30')
                  : activeTable.status === 'por_cobrar'
                  ? (isLight ? 'bg-purple-100 text-purple-800 border-purple-300' : 'bg-purple-500/20 text-purple-400 border-purple-500/30')
                  : activeTable.status === 'en_toma'
                  ? (isLight ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-amber-500/20 text-amber-300 border-amber-500/30')
                  : (isLight ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30')
              }`}>
                {activeTable.status === 'en_preparacion'
                  ? 'En Preparación'
                  : activeTable.status === 'por_cobrar'
                  ? 'Por Cobrar'
                  : activeTable.status === 'en_toma'
                  ? 'En Toma'
                  : 'Libre'}
              </span>
            </div>
          </div>

          {/* Barra de pestañas móviles (Catálogo / Comanda) solo visible en pantallas < lg */}
          <div className={`lg:hidden flex border-b ${
            isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-800'
          }`}>
            <button
              onClick={() => setMobileTab('menu')}
              className={`flex-1 py-2.5 text-center text-xs font-black transition-all border-b-2 flex items-center justify-center gap-1.5 ${
                mobileTab === 'menu'
                  ? 'border-orange-500 text-orange-600 dark:text-orange-400 bg-orange-500/10'
                  : isLight
                  ? 'border-transparent text-slate-600 hover:text-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>🍽️ Carta / Menú</span>
            </button>
            <button
              onClick={() => setMobileTab('comanda')}
              className={`flex-1 py-2.5 text-center text-xs font-black transition-all border-b-2 flex items-center justify-center gap-1.5 ${
                mobileTab === 'comanda'
                  ? 'border-orange-500 text-orange-600 dark:text-orange-400 bg-orange-500/10'
                  : isLight
                  ? 'border-transparent text-slate-600 hover:text-slate-900'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>📋 Comanda ({activeTable.items.length})</span>
              {activeTable.total > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-mono">
                  S/ {activeTable.total.toFixed(2)}
                </span>
              )}
            </button>
          </div>

          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        <div className={`flex-1 flex flex-col overflow-hidden min-h-0 border-r ${
          isLight ? 'border-slate-300' : 'border-slate-800'
        } ${mobileTab === 'comanda' ? 'hidden lg:flex' : 'flex'}`}>
          <div className={'p-3 border-b flex items-center justify-between gap-3 ' + (isLight ? 'bg-slate-200/70 border-slate-300' : 'bg-slate-900/60 border-slate-800')}>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {menuConfig.lines.map(line => {
                const isSelected = selectedLineId === line.id;
                const defaultActiveStyle = line.theme?.activeTabClass || 'bg-orange-600 text-white shadow-orange-600/30 ring-2 ring-orange-400';

                return (
                  <button
                    key={line.id}
                    onClick={() => { setSelectedLineId(line.id); setSelectedCategoryId('all'); }}
                    className={'flex items-center gap-2 px-3.5 py-2 rounded-2xl font-black text-xs md:text-sm tracking-wide transition-all shadow shrink-0 ' +
                      (isSelected
                        ? (line.theme?.activeTabClass || defaultActiveStyle)
                        : isLight
                        ? 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-300'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700')}
                  >
                    <span>{line.name}</span>
                  </button>
                );
              })}
              {combos.filter(c => c.isActive).length > 0 && (
                <button
                  onClick={() => { setSelectedLineId('combos'); setSelectedCategoryId('all'); }}
                  className={'flex items-center gap-2 px-3.5 py-2 rounded-2xl font-black text-xs md:text-sm tracking-wide transition-all shadow shrink-0 ' +
                    (selectedLineId === 'combos' ? 'bg-amber-600 text-white shadow-amber-600/30 ring-2 ring-amber-400' : isLight ? 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-300' : 'bg-slate-800 text-slate-300 hover:bg-slate-700')}
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>✨ Combos & Promos</span>
                </button>
              )}
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-bold text-slate-400">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span>Despacho Lean: &lt; 3 min</span>
            </div>
          </div>

          {selectedLineId !== 'combos' && (
            <div className={'px-3 py-2.5 border-b space-y-2 ' + (isLight ? 'bg-white border-slate-300' : 'bg-slate-950/40 border-slate-800')}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={e => setCatalogSearch(e.target.value)}
                    placeholder="Buscar producto o SKU..."
                    className={`w-full pl-8 pr-6 py-1.5 rounded-xl border text-xs font-semibold focus:outline-none ${
                      isLight
                        ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-orange-500'
                        : 'bg-slate-900 border-slate-700 text-white focus:border-orange-400'
                    }`}
                  />
                  {catalogSearch && (
                    <button
                      type="button"
                      onClick={() => setCatalogSearch('')}
                      className="absolute right-2 top-2 text-slate-400 hover:text-rose-500"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {canManage86 && (
                  <button
                    type="button"
                    onClick={() => setShowMode86(prev => !prev)}
                    title="Pausar o reactivar productos específicos agotados hoy (Modo 86)"
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-black flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      showMode86
                        ? 'bg-rose-600 text-white border-rose-500 shadow-sm'
                        : isLight
                        ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{showMode86 ? 'Salir Modo 86' : 'Agotados (86)'}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={'px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ' +
                    (selectedCategoryId === 'all' ? 'bg-orange-600 text-white shadow-sm' : isLight ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-slate-800 text-slate-300 hover:bg-slate-700')}
                >
                  Todos los productos
                </button>
                {activeLine.categories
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
                      type="button"
                      key={cat.id}
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={'px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ' +
                        (selectedCategoryId === cat.id ? 'bg-orange-600 text-white shadow-sm' : isLight ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-slate-800 text-slate-300 hover:bg-slate-700')}
                    >
                      {cat.name}
                    </button>
                  ))}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-2 sm:p-4">
            {showMode86 && selectedLineId !== 'combos' && (
              <div
                className={`mb-3 px-3 py-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                  isLight
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                }`}
              >
                <span className="font-bold">
                  Modo 86 activo: toca un producto específico para pausarlo (agotado) o reactivarlo.
                </span>
                <button
                  type="button"
                  onClick={() => setShowMode86(false)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-black cursor-pointer"
                >
                  Finalizar
                </button>
              </div>
            )}
            {selectedLineId === 'combos' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3">
                {combos.filter(c => c.isActive).length === 0 ? (
                  <div className="col-span-full text-center py-10 text-slate-500 text-xs">
                    No hay combos activos en este momento.
                  </div>
                ) : (
                  combos.filter(c => c.isActive).map(combo => {
                    const comboAlert = getComboStockAlert(combo);
                    return (
                    <button
                      key={combo.id}
                      type="button"
                      onClick={() => addComboToActiveTable(combo)}
                      className={`h-24 sm:h-28 rounded-2xl p-2.5 border transition-all text-left flex flex-col justify-between shadow-sm active:scale-95 select-none ${
                        comboAlert.isLow ? 'ring-2 ring-amber-400 border-amber-400 ' : ''
                      } ${
                        isLight
                          ? 'bg-amber-50 hover:bg-amber-100/70 border-amber-300 text-slate-900'
                          : 'bg-amber-950/30 hover:bg-amber-900/40 border-amber-500/40 text-amber-100'
                      }`}
                    >
                      <div className="flex-1 overflow-hidden w-full">
                        <span className="text-[9px] font-mono font-black uppercase text-amber-500 block truncate">
                          {combo.sku}
                        </span>
                        <h3 className="text-xs sm:text-sm font-black leading-tight line-clamp-2 mt-0.5">
                          {combo.shortName || combo.name}
                        </h3>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-amber-500/20 w-full">
                        <span className="font-mono text-xs sm:text-sm font-black text-amber-500">
                          S/ {combo.price.toFixed(2)}
                        </span>
                        <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 text-xs font-black flex items-center justify-center">
                          +
                        </span>
                      </div>
                    </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3">
                {displayedProducts.map(product => {
                  const hasSlots = product.flavorSlots && product.flavorSlots.length > 0;
                  const hasModifiers = (product.quickModifiers && product.quickModifiers.length > 0) || hasSlots || (product.servingOptions && product.servingOptions.length > 0);
                  const stockAlert = getProductStockAlert(product);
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
                          if (hasModifiers) {
                            handleOpenModifiers(product);
                          } else {
                            addItemToActiveTable(product, []);
                          }
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (showMode86) {
                              toggleProductActive(product.id);
                            } else if (!isPaused) {
                              if (hasModifiers) handleOpenModifiers(product);
                              else addItemToActiveTable(product, []);
                            }
                          }
                        }}
                        className={`h-24 sm:h-28 rounded-2xl p-2.5 border transition-all text-left flex flex-col justify-between shadow-sm active:scale-95 select-none relative cursor-pointer ${
                          isPaused
                            ? 'opacity-55 border-rose-500/60 ring-1 ring-rose-500/30 '
                            : stockAlert.isLow
                            ? 'ring-2 ring-amber-400 border-amber-400 '
                            : ''
                        } ${
                          isLight
                            ? 'bg-white hover:bg-slate-50 border-slate-200 text-slate-900 shadow-sm'
                            : 'bg-slate-900/90 hover:bg-slate-800 border-slate-800 text-white'
                        }`}
                      >
                        <div className="flex-1 overflow-hidden w-full">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[9px] font-mono uppercase font-bold text-slate-400 truncate">
                              {product.sku}
                            </span>
                            {isPaused ? (
                              <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white font-mono">
                                AGOTADO
                              </span>
                            ) : hasSlots ? (
                              <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 flex items-center gap-0.5 font-mono">
                                ⚙️ OPCIONES
                              </span>
                            ) : hasModifiers ? (
                              <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-600 dark:text-orange-400 font-mono">
                                + EXTRAS
                              </span>
                            ) : null}
                          </div>
                        <h3 className="text-xs sm:text-sm font-black leading-tight line-clamp-2 mt-1">
                          {product.shortName || product.name}
                        </h3>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-800 w-full">
                        <span className="font-mono text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400">
                          S/ {product.price.toFixed(2)}
                        </span>
                        {showMode86 ? (
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black border transition-colors ${
                              isPaused
                                ? 'bg-emerald-600 text-white border-emerald-500'
                                : isLight
                                ? 'bg-slate-100 hover:bg-rose-600 text-slate-700 hover:text-white border-slate-300'
                                : 'bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white border-slate-700'
                            }`}
                          >
                            {isPaused ? 'Reactivar' : 'Pausar'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => handleFastAdd(product, e)}
                            aria-label={`Añadir ${product.name}`}
                            className="w-8 h-8 rounded-full bg-orange-600 hover:bg-orange-500 text-white text-sm font-black flex items-center justify-center shadow"
                          >
                            +
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <PosCartSummaryPanel
          isLight={isLight}
          mobileTab={mobileTab}
          activeTable={activeTable}
          ingredients={ingredients}
          localCustomerName={localCustomerName}
          onCustomerNameChange={handleCustomerNameChange}
          onClearActiveTable={clearActiveTable}
          onOpenManualDisposables={() => {
            setSelectedManualIngId(disposableOptions[0]?.id || '');
            setManualQty(1);
            setManualPrice(0.0);
            setShowManualDisposablesModal(true);
          }}
          onToggleDisposables={handleToggleDisposables}
          onUpdateItemQuantity={updateItemQuantity}
          onRemoveItemFromTable={removeItemFromTable}
          onRemoveManualDisposable={removeManualDisposableFromTable}
          autoDisposablesCost={autoDisposablesCost}
          autoDisposablesCharge={autoDisposablesCharge}
          posNotice={posNotice}
          onDismissNotice={() => setPosNotice(null)}
          isCashOpen={isCashOpen}
          canOpenCash={canOpenCash}
          onNavigateToCash={onNavigateToCash}
          canSendToKitchen={canSendToKitchen}
          unsentItemsCount={unsentItemsCount}
          onSendToKitchen={handleSendToKitchen}
          onOpenPreBill={() => setTicketModalState({ order: null })}
          canCheckout={canCheckout}
          onSelectCheckoutMethod={method => setCheckoutModalMethod(method)}
        />
      </div>
    </div>
  )}

      {/* Botón flotante de acceso a Comanda en Móviles cuando se está explorando el Menú */}
      {posViewMode === 'order' && mobileTab === 'menu' && activeTable.items.length > 0 && (
        <div className="lg:hidden fixed bottom-16 sm:bottom-4 left-4 right-4 z-40">
          <button
            onClick={() => setMobileTab('comanda')}
            className="w-full py-3.5 px-5 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white font-black text-sm shadow-2xl shadow-orange-600/50 flex items-center justify-between active:scale-95 transition-all border border-orange-400/40"
          >
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-white text-orange-600 text-xs flex items-center justify-center font-bold">
                {activeTable.items.length}
              </span>
              <span>Ver Comanda {activeTable.tableName}</span>
            </div>
            <span className="font-mono text-base font-extrabold">
              S/ {activeTable.total.toFixed(2)} →
            </span>
          </button>
        </div>
      )}

      <PosProductCustomizeModal
        product={activeProductForModal}
        isLight={isLight}
        brandHex={brandHex}
        ingredients={ingredients}
        toppingsMaster={toppingsMaster}
        tempSlotSelections={tempSlotSelections}
        setTempSlotSelections={setTempSlotSelections}
        tempServingSelection={tempServingSelection}
        setTempServingSelection={setTempServingSelection}
        tempModifiers={tempModifiers}
        variantPickingMod={variantPickingMod}
        setVariantPickingMod={setVariantPickingMod}
        tempItemNote={tempItemNote}
        setTempItemNote={setTempItemNote}
        getFlavorInfo={getFlavorInfo}
        onToggleModifier={toggleModalModifier}
        onSelectModifierVariant={handleSelectModifierVariant}
        onClose={() => {
          setActiveProductForModal(null);
          setVariantPickingMod(null);
        }}
        onConfirmAdd={confirmModalAdd}
      />

      {showManualDisposablesModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className={'border rounded-3xl p-5 max-w-sm w-full shadow-2xl animate-in fade-in zoom-in-95 ' + (isLight ? 'bg-white border-slate-200 text-slate-800' : 'bg-slate-900 border-slate-800 text-white')}>
            <div className="flex items-start justify-between pb-3 border-b border-slate-300 dark:border-slate-800 mb-3">
              <div>
                <span className="text-xs font-mono uppercase font-bold text-purple-500">Descartable Libre</span>
                <h3 className="text-base font-black">Añadir Táper / Bolsa / Extra</h3>
              </div>
              <button onClick={() => setShowManualDisposablesModal(false)} className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center font-bold">✕</button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[10px] uppercase font-bold text-slate-400">Tipo de Empaque</label>
                <select
                  value={selectedManualIngId || (disposableOptions[0]?.id || '')}
                  onChange={e => setSelectedManualIngId(e.target.value)}
                  className={'w-full mt-1 px-3 py-2 rounded-xl text-xs font-bold border ' + (isLight ? 'bg-slate-50 border-slate-300 text-slate-800' : 'bg-slate-950 border-slate-800 text-white')}
                >
                  {disposableOptions.map(disp => (
                    <option key={disp.id} value={disp.id}>{disp.name} (Stock: {disp.stock} und)</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-400">Cantidad (Unidades)</label>
                <div className="flex items-center gap-2 mt-1">
                  <button type="button" onClick={() => setManualQty(prev => Math.max(1, prev - 1))} className="w-9 h-9 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-sm">-</button>
                  <span className="flex-1 text-center font-mono font-black text-base">{manualQty}</span>
                  <button type="button" onClick={() => setManualQty(prev => prev + 1)} className="w-9 h-9 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-sm">+</button>
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-400">Precio a Cobrar al Cliente (S/ PEN)</label>
                <input
                  type="number"
                  step="0.10"
                  value={manualPrice}
                  onChange={e => setManualPrice(parseFloat(e.target.value) || 0)}
                  placeholder="0.00 Cortesía"
                  className={'w-full mt-1 px-3 py-2 rounded-xl text-xs font-bold font-mono border ' + (isLight ? 'bg-slate-50 border-slate-300 text-slate-800' : 'bg-slate-950 border-slate-800 text-white')}
                />
                <span className="text-[10px] text-slate-500">Dejar en 0.00 si se entrega como cortesía</span>
              </div>
            </div>

            <div className="flex gap-2 pt-4">
              <button type="button" onClick={() => setShowManualDisposablesModal(false)} className="flex-1 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs">Cancelar</button>
              <button type="button" onClick={handleAddManualDisposable} className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black text-xs shadow">Añadir Descartable</button>
            </div>
          </div>
        </div>
      )}

      <PosMergeTablesModal
        isOpen={showMergeModal}
        isLight={isLight}
        tables={tables}
        tablesConfig={tablesConfig}
        mergePrimaryId={mergePrimaryId}
        setMergePrimaryId={setMergePrimaryId}
        mergeSecondaryIds={mergeSecondaryIds}
        setMergeSecondaryIds={setMergeSecondaryIds}
        onClose={() => setShowMergeModal(false)}
        onConfirmMerge={(primaryId, secondaryIds) => {
          mergeTables(primaryId, secondaryIds);
          setShowMergeModal(false);
          setPosViewMode('order');
        }}
      />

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
            // ignore confetti error
          }

          const shouldEmitDoc = Boolean(fiscalSelection);
          const shouldShowTicket = openReceiptAfter || (fiscalSelection && fiscalSelection.docType !== '00');

          if (!shouldEmitDoc || !fiscalSelection) {
            if (openReceiptAfter) {
              setTicketModalState({ order: createdOrder, electronicDoc: null });
            } else if (!isPartialSplit) {
              setPosViewMode('tables');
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
                setPosViewMode('tables');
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
                setPosViewMode('tables');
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
            setPosViewMode('tables');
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