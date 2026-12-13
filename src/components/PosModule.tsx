import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Plus, Minus, Trash2, CreditCard, Banknote, QrCode, User, Coffee, Send, Package, Sparkles, AlertTriangle,
  ArrowLeft, ChevronRight, X, Link2, Unlink, Search, Printer, ArrowRightLeft, Power, Layers
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useApp } from '../context/AppContext';
import type { Product, QuickModifier, OrderItem, OrderItemModifier, Combo, BomItem, SelectedFlavorSlot, SelectedServing, Order } from '../types';
import { ColorFigure } from './ui/ColorFigure';
import { SodaIcon } from './ui/SodaIcons';
import type { CupSizesData, SodaTableData } from '../lib/colorfigures/figures';
import { buildCupSizeOptions, getEffectiveBomMultiplier, getServingEmoji } from '../lib/servingHelpers';
import {
  PosCheckoutModal,
  PosVoidModal,
  PosTransferModal,
  PosTicketModal
} from './PosOperationalModals';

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
  const canCheckout = !currentUser || currentUser.role === 'admin' || currentUser.role === 'caja';
  const canVoidSent = !currentUser || currentUser.role === 'admin' || currentUser.role === 'caja';
  const canOpenCash = !currentUser || currentUser.role === 'admin' || currentUser.role === 'caja';
  const canManage86 = !currentUser || currentUser.role === 'admin' || currentUser.role === 'caja' || currentUser.role === 'barra';
  const isCashOpen = Boolean(activeCashShift);
  const [posNotice, setPosNotice] = useState<string | null>(null);
  // Modo de visualización: 'tables' (Salón de mesas con tarjetas grandes) | 'order' (Toma de pedidos en mesa)
  const [posViewMode, setPosViewMode] = useState<'tables' | 'order'>('tables');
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
  const [ticketModalState, setTicketModalState] = useState<{ order: Order | null } | null>(null);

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

  const getFlavorInfo = (ingredientId: string, requiredQuantity: number = 0.001) => {
    const ing = ingredients.find(i => i.id === ingredientId);
    const cat = ing?.category ? ingredientCategories.find(c => c.id === ing.category || c.name === ing.category) : null;
    const emoji = ing?.icon || cat?.icon || '📦';
    return {
      ing,
      id: ingredientId,
      name: ing?.name || ingredientId,
      fullName: ing?.name || ingredientId,
      emoji,
      stock: ing?.stock || 0,
      unit: ing?.unit || 'und',
      cost: ing?.costPerUnit || 0,
      isAvailable: (ing?.stock || 0) >= Math.max(requiredQuantity, 0.001)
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

              <button
                type="button"
                disabled={!isCashOpen}
                title={!isCashOpen ? 'Abre un turno de caja para emitir nuevos pedidos' : 'Crear pedido para llevar'}
                onClick={() => {
                  if (!isCashOpen) return;
                  const newTableId = addTakeoutTable();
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
                onClick={() => setPosViewMode('tables')}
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
        <div className={`w-full lg:w-96 flex flex-col justify-between border-t lg:border-t-0 lg:border-l shadow-2xl h-full min-h-0 shrink-0 ${
          isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-800'
        } ${mobileTab === 'menu' ? 'hidden lg:flex' : 'flex'}`}>
          <div className={'p-3 border-b flex items-center justify-between ' + (isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950/60 border-slate-800')}>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-orange-500 animate-pulse"></div>
              <div>
                <h2 className={'font-black text-sm flex items-center gap-2 ' + (isLight ? 'text-slate-900' : 'text-white')}>
                  <span>Comanda {activeTable.tableName}</span>
                  <span className={'text-[10px] font-mono uppercase px-2 py-0.5 rounded-full font-bold ' + (isLight ? 'bg-slate-200 text-slate-800' : 'bg-slate-800 text-slate-300')}>
                    {activeTable.status.replace('_', ' ')}
                  </span>
                </h2>
                <span className="text-[10px] text-slate-500 font-semibold">
                  {activeTable.items.length} {activeTable.items.length === 1 ? 'producto' : 'productos'}
                </span>
              </div>
            </div>
            {activeTable.items.length > 0 && (
              <button onClick={clearActiveTable} className="text-xs text-rose-500 hover:text-rose-600 p-1 flex items-center gap-1 font-bold">
                <Trash2 className="w-3.5 h-3.5" /> Vaciar
              </button>
            )}
          </div>

          <div className={'px-3 py-2 border-b flex items-center justify-between ' + (isLight ? 'bg-slate-50/70 border-slate-300' : 'bg-slate-950/40 border-slate-800')}>
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-purple-500" />
              <div>
                <span className={'text-xs font-bold ' + (isLight ? 'text-slate-900' : 'text-white')}>Descartables Pedido</span>
                <p className="text-[10px] text-slate-500">Vasos y cajas de receta</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowManualDisposablesModal(true)}
                className="px-2 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 text-purple-700 dark:text-purple-300 text-[11px] font-bold border border-purple-500/30"
              >
                + Táper/Bolsa
              </button>
              <button
                onClick={handleToggleDisposables}
                className={'w-11 h-6 rounded-full p-1 transition-all flex items-center ' + (activeTable.enableDisposables ? 'bg-purple-600 justify-end' : 'bg-slate-400 dark:bg-slate-700 justify-start')}
              >
                <div className="w-4 h-4 rounded-full bg-white shadow-md"></div>
              </button>
            </div>
          </div>

          <div className={'px-3 py-2 border-b flex items-center gap-2 ' + (isLight ? 'bg-white border-slate-300' : 'bg-slate-950/20 border-slate-800/60')}>
            <User className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Cliente / Nota de mesa..."
              value={localCustomerName}
              onChange={e => handleCustomerNameChange(e.target.value)}
              className={'w-full bg-transparent text-xs placeholder-slate-400 focus:outline-none font-semibold ' + (isLight ? 'text-slate-900' : 'text-white')}
            />
          </div>

          <div className={'flex-1 overflow-y-auto p-2 space-y-1.5 divide-y ' + (isLight ? 'divide-slate-200' : 'divide-slate-800/40')}>
            {activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center">
                <Coffee className="w-10 h-10 text-slate-400 mb-2" />
                <p className={'text-sm font-bold ' + (isLight ? 'text-slate-700' : 'text-slate-400')}>Mesa libre</p>
                <p className="text-xs text-slate-500 mt-1">Toca productos del menú para tomar pedido.</p>
              </div>
            ) : (
              <>
                {activeTable.items.map(item => {
                  const missingIngBom = item.recipeBom?.find(b => {
                    const ing = ingredients.find(i => i.id === b.ingredientId);
                    return ing && (ing.stock < (b.quantity * item.quantity) || ing.stock <= 0);
                  });
                  const missingIng = missingIngBom ? ingredients.find(i => i.id === missingIngBom.ingredientId) : null;

                  return (
                  <div key={item.id} className="pt-2 flex items-start justify-between gap-2">
                    <div className="flex-1">
                      <div className="flex items-baseline justify-between">
                        <span className={'font-black text-xs flex items-center gap-1.5 ' + (isLight ? 'text-slate-900' : 'text-slate-100')}>
                          <span>{item.name}</span>
                          {item.isCombo && (
                            <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-1.5 py-0.2 rounded font-bold">
                              COMBO
                            </span>
                          )}
                        </span>
                        <span className={'text-xs font-black ' + (isLight ? 'text-emerald-700' : 'text-amber-300')}>S/ {item.itemTotal.toFixed(2)}</span>
                      </div>
                      {item.isCombo && item.comboItems && (
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {item.comboItems.map(ci => `${ci.quantity}x ${ci.name}`).join(' + ')}
                        </div>
                      )}
                      {item.selectedSlots && item.selectedSlots.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {item.selectedSlots.map((s, sIdx) => (
                            <span key={sIdx} className="text-[10px] bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 px-2 py-0.5 rounded-lg border border-cyan-500/30 font-bold flex items-center gap-1">
                              <span>✨</span>
                              <span>{s.slotLabel ? `${s.slotLabel}: ` : ''}{s.ingredientName}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      {item.selectedServing && (() => {
                        const sMult = getEffectiveBomMultiplier(item.selectedServing);
                        return (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-0.5 flex items-center gap-1 flex-wrap">
                            <span>{getServingEmoji(item.selectedServing.name, item.selectedServing.visualKind)}</span>
                            <span>Servir: {item.selectedServing.name}</span>
                            {sMult !== 1 && (
                              <span className="px-1 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-mono font-black">
                                ×{sMult}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                      {item.selectedModifiers.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {item.selectedModifiers.map(mod => (
                            <span key={mod.id} className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1.5 py-0.2 rounded border border-slate-300 dark:border-slate-700 font-medium">
                              {mod.label} {mod.priceDelta > 0 && ('(+S/' + mod.priceDelta + ')')}
                            </span>
                          ))}
                        </div>
                      )}

                      {item.notes && (
                        <div className="mt-1 text-[10px] font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1 bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                          <span>📝</span>
                          <span>{item.notes}</span>
                        </div>
                      )}

                      {missingIng && (
                        <div className="flex items-center gap-1.5 text-[10px] text-amber-700 dark:text-amber-400 font-bold bg-amber-500/15 px-2 py-1 rounded-lg border border-amber-500/30 mt-1.5">
                          <AlertTriangle className="w-3 h-3 text-amber-500 flex-shrink-0" />
                          <span>Kárdex: {missingIng.name} ({missingIng.stock} {missingIng.unit}) — Verificar con barra</span>
                        </div>
                      )}

                      <div className="flex items-center gap-2 mt-2">
                        <div className={'flex items-center rounded-xl p-0.5 border ' + (isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-800 border-slate-700')}>
                          <button type="button" onClick={() => updateItemQuantity(item.id, -1)} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"><Minus className="w-3.5 h-3.5" /></button>
                          <span className={'px-2.5 text-xs font-black min-w-[24px] text-center ' + (isLight ? 'text-slate-900' : 'text-white')}>{item.quantity}</span>
                          <button type="button" onClick={() => updateItemQuantity(item.id, 1)} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"><Plus className="w-3.5 h-3.5" /></button>
                        </div>
                        <button type="button" onClick={() => removeItemFromTable(item.id)} className="text-[11px] text-slate-500 hover:text-rose-500 px-2 py-1.5 font-semibold cursor-pointer">Quitar</button>
                      </div>
                    </div>
                  </div>
                );
              })}

                {activeTable.enableDisposables && activeTable.items.length > 0 && (
                  <div className="pt-2 flex items-center justify-between text-xs bg-cyan-50 dark:bg-cyan-950/20 p-2 rounded-xl border border-cyan-200 dark:border-cyan-900/40">
                    <div>
                      <span className="font-bold text-cyan-700 dark:text-cyan-300 flex items-center gap-1">
                        <Package className="w-3.5 h-3.5" />
                        Descartables Pedido
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {autoDisposablesCost > 1.50
                          ? `Costo real: S/ ${autoDisposablesCost.toFixed(2)} (> S/ 1.50)`
                          : `Tarifa estándar (costo real S/ ${autoDisposablesCost.toFixed(2)})`}
                      </span>
                    </div>
                    <span className="font-mono font-black text-cyan-600">
                      +S/ {autoDisposablesCharge.toFixed(2)}
                    </span>
                  </div>
                )}

                {(activeTable.manualDisposables || []).map(manual => (
                  <div key={manual.ingredientId} className="pt-2 flex items-center justify-between text-xs bg-purple-50 dark:bg-purple-950/20 p-2 rounded-xl border border-purple-200 dark:border-purple-900/40">
                    <div>
                      <span className="font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1"><Package className="w-3.5 h-3.5" />{manual.quantity}x {manual.name}</span>
                      <span className="text-[10px] text-slate-500">{manual.unitPrice > 0 ? ('S/ ' + manual.unitPrice.toFixed(2) + ' c/u') : 'Cortesía (S/ 0.00)'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-black text-purple-600">S/ {(manual.quantity * manual.unitPrice).toFixed(2)}</span>
                      <button onClick={() => removeManualDisposableFromTable(activeTable.tableId, manual.ingredientId)} className="text-rose-500 hover:text-rose-600 p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className={'p-3 border-t space-y-2 shrink-0 ' + (isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-950/80 border-slate-800')}>
            <div className="flex items-baseline justify-between px-1">
              <span className={'text-sm font-black ' + (isLight ? 'text-slate-700' : 'text-slate-300')}>TOTAL MESA</span>
              <span className={'text-2xl font-black ' + (isLight ? 'text-emerald-700' : 'text-emerald-400')}>S/ {activeTable.total.toFixed(2)}</span>
            </div>

            {posNotice && (
              <div
                role="alert"
                className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 ${
                  isLight
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
                }`}
              >
                <span>{posNotice}</span>
                <button
                  type="button"
                  onClick={() => setPosNotice(null)}
                  className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {!isCashOpen && (
              <div
                className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 ${
                  isLight
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                }`}
              >
                <span>
                  {canOpenCash
                    ? 'Caja cerrada: abre turno para emitir órdenes.'
                    : 'Caja cerrada: pide a Caja abrir turno.'}
                </span>
                {canOpenCash && onNavigateToCash && (
                  <button
                    type="button"
                    onClick={onNavigateToCash}
                    className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-black text-[10px] whitespace-nowrap cursor-pointer"
                  >
                    Abrir Caja
                  </button>
                )}
              </div>
            )}

            <button
              disabled={!canSendToKitchen}
              onClick={handleSendToKitchen}
              className={`w-full py-2.5 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all ${
                canSendToKitchen
                  ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-lg shadow-cyan-600/30 cursor-pointer active:scale-95'
                  : 'bg-slate-300 dark:bg-slate-800 text-slate-500 dark:text-slate-400 opacity-60 cursor-not-allowed shadow-none'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>
                {!isCashOpen
                  ? 'CAJA CERRADA — ABRE TURNO'
                  : activeTable.status === 'en_preparacion'
                  ? unsentItemsCount > 0
                    ? `ENVIAR ${unsentItemsCount} NUEVOS ÍTEMS A BARRA`
                    : 'EN PREPARACIÓN EN BARRA (<3 MIN)'
                  : activeTable.items.length === 0
                  ? 'SIN ÍTEMS EN COMANDA'
                  : unsentItemsCount > 0
                  ? 'ENVIAR COMANDA A BARRA'
                  : 'ENVIADO A BARRA'}
              </span>
            </button>

            {/* Acciones secundarias de comanda: Táper/Bolsa y Pre-cuenta */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedManualIngId(disposableOptions[0]?.id || '');
                  setManualQty(1);
                  setManualPrice(0.00);
                  setShowManualDisposablesModal(true);
                }}
                className="py-1.5 px-2.5 rounded-xl border border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer"
              >
                <Package className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">+ Táper / Bolsa</span>
              </button>
              <button
                type="button"
                disabled={activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0}
                onClick={() => setTicketModalState({ order: null })}
                className={`py-1.5 px-2.5 rounded-xl border font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-40 ${
                  isLight
                    ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                }`}
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>Pre-cuenta</span>
              </button>
            </div>

            {canCheckout ? (
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
                  onClick={() => setCheckoutModalMethod('yape_plin')}
                  className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  <span>YAPE/PLIN</span>
                </button>
                <button
                  type="button"
                  disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
                  onClick={() => setCheckoutModalMethod('efectivo')}
                  className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>EFECTIVO</span>
                </button>
                <button
                  type="button"
                  disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
                  onClick={() => setCheckoutModalMethod('tarjeta')}
                  className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>TARJETA</span>
                </button>
                <button
                  type="button"
                  disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
                  onClick={() => setCheckoutModalMethod('mixto')}
                  className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                  <span>MIXTO</span>
                </button>
              </div>
            ) : (
              <div
                className={`p-2 rounded-xl border text-center text-[11px] font-bold ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-600'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400'
                }`}
              >
                Cobro habilitado solo para Caja o Admin. Emite Pre-cuenta para el cliente.
              </div>
            )}
          </div>
        </div>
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

      {activeProductForModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className={'border rounded-3xl p-5 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl animate-in fade-in zoom-in-95 flex flex-col justify-between ' + (isLight ? 'bg-white border-slate-200 text-slate-800' : 'bg-slate-900 border-slate-800 text-white')}>
            <div>
              {/* Header del Modal */}
              <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-orange-500 uppercase font-black">
                      {activeProductForModal.flavorSlots?.length ? '✨ Personalizar Receta / Opciones' : 'Personalizar Receta'}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">({activeProductForModal.sku})</span>
                  </div>
                  <h3 className="text-xl font-black mt-0.5">{activeProductForModal.name}</h3>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-emerald-600 dark:text-emerald-400 font-black text-sm">
                      Precio Base: S/ {activeProductForModal.price.toFixed(2)}
                    </span>
                    {activeProductForModal.flavorSlots && activeProductForModal.flavorSlots.length > 0 && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-500 font-bold">
                        {activeProductForModal.flavorSlots.length} {activeProductForModal.flavorSlots.length === 1 ? 'opción requerida' : 'opciones requeridas'}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveProductForModal(null);
                    setVariantPickingMod(null);
                  }}
                  className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center font-bold"
                >
                  ✕
                </button>
              </div>

              {/* 1. SELECCIÓN DE OPCIONES Y VARIANTES DINÁMICAS (PANES, HELADOS, LECHES, ETC.) */}
              {activeProductForModal.flavorSlots && activeProductForModal.flavorSlots.length > 0 && (
                <div className="mb-5 space-y-4 bg-cyan-500/5 p-4 rounded-2xl border border-cyan-500/20">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
                      <span>✨</span>
                      <span>1. Opciones & Variantes a Elección (Obligatorio)</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {activeProductForModal.flavorSlots.length} {activeProductForModal.flavorSlots.length === 1 ? 'opción requerida' : 'opciones requeridas'}
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    {activeProductForModal.flavorSlots.map(slot => {
                      const selectedIngId = tempSlotSelections[slot.slotIndex];
                      const selectedInfo = selectedIngId ? getFlavorInfo(selectedIngId, slot.quantity) : null;

                      // Obtener los insumos permitidos: de allowedIngredientIds o de su categoría vinculada
                      let allowedIds: string[] = [];
                      if (slot.allowedIngredientIds && slot.allowedIngredientIds.length > 0) {
                        allowedIds = slot.allowedIngredientIds;
                      } else if (slot.category && slot.category !== 'todas') {
                        allowedIds = ingredients.filter(i => i.category === slot.category).map(i => i.id);
                      } else {
                        allowedIds = ingredients.map(i => i.id);
                      }

                      return (
                        <div key={slot.slotIndex} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-500 text-[10px] flex items-center justify-center font-bold">
                                {slot.slotIndex + 1}
                              </span>
                              <span>{slot.label}:</span>
                              <span className="text-[10px] font-normal text-slate-400 font-mono">
                                ({slot.quantity} {slot.unit})
                              </span>
                            </span>
                            <span className="text-cyan-600 dark:text-cyan-400 font-black flex items-center gap-1">
                              {selectedInfo ? `${selectedInfo.emoji} ${selectedInfo.name} ✓` : 'Toca una opción'}
                            </span>
                          </div>

                          {/* Chips de Opciones para este Slot */}
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                            {allowedIds.map(ingId => {
                              const info = getFlavorInfo(ingId, slot.quantity);
                              const isSlotSelected = selectedIngId === ingId;

                              return (
                                <button
                                  key={ingId}
                                  type="button"
                                  disabled={!info.isAvailable}
                                  onClick={() => {
                                    setTempSlotSelections(prev => ({
                                      ...prev,
                                      [slot.slotIndex]: ingId
                                    }));
                                  }}
                                  className={`p-2 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-0.5 ${
                                    !info.isAvailable
                                      ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-800'
                                      : isSlotSelected
                                      ? 'bg-cyan-500 text-slate-950 font-black border-cyan-400 shadow-md ring-2 ring-cyan-400'
                                      : isLight
                                      ? 'bg-white hover:bg-cyan-50 border-slate-300 text-slate-800'
                                      : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200'
                                  }`}
                                >
                                  <span className="text-base leading-none">{info.emoji}</span>
                                  <span className="text-[11px] font-bold truncate max-w-full">{info.name}</span>
                                  <span className={`text-[9px] font-mono ${isSlotSelected ? 'text-slate-900 font-semibold' : 'text-slate-400'}`}>
                                    {info.isAvailable ? `Stock: ${info.stock.toFixed(info.unit === 'und' ? 0 : 1)} ${info.unit}` : 'Agotado'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. OPCIÓN DE SERVIR / PRESENTACIÓN */}
              {activeProductForModal.servingOptions && activeProductForModal.servingOptions.length > 0 && (() => {
                const srvOpts = activeProductForModal.servingOptions;
                const cupOpts = buildCupSizeOptions(srvOpts);

                return (
                <div className="mb-5 space-y-2">
                  <span className="text-xs font-black uppercase text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <SodaIcon name="cup" size={16} />
                    <span>Presentación / Opciones de Servido</span>
                  </span>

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
                      className="w-full h-28 cf-card-soft p-2 cursor-pointer"
                      ariaLabel="Selector visual de tamaños o presentaciones"
                    />
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {srvOpts.map(srv => {
                      const isSelected = tempServingSelection === srv.id;
                      const icon = getServingEmoji(srv.name, srv.visualKind);
                      const mult = getEffectiveBomMultiplier(srv);

                      return (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => setTempServingSelection(srv.id)}
                          className={`p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 flex-wrap ${
                            isSelected
                              ? 'bg-orange-600 text-white border-orange-500 shadow-md ring-2 ring-orange-400'
                              : isLight
                              ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-700'
                              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                          }`}
                        >
                          <span>{icon}</span>
                          <span>{srv.name}</span>
                          {mult !== 1 && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/15 font-mono font-black">
                              ×{mult}
                            </span>
                          )}
                          {srv.priceDelta && srv.priceDelta > 0 ? (
                            <span className="text-[10px] opacity-80 font-mono font-normal">
                              (+S/ {srv.priceDelta.toFixed(2)})
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
                );
              })()}

              {/* 3. MODIFICADORES & TOPPINGS ADICIONALES */}
              {activeProductForModal.quickModifiers.length > 0 && (
                <div className="space-y-2 mb-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                      <span>✨</span>
                      <span>3. Toppings & Adicionales (Opcional)</span>
                    </span>
                    <span className="text-[10px] text-slate-400">Toppings con costo extra</span>
                  </div>

                  {/* Sub-selector flotante si se pulsó un topping polimórfico con variantes (ej. + Bola de Helado) */}
                  {variantPickingMod && (
                    <div className="p-3 bg-amber-500/10 border border-amber-500/40 rounded-2xl mb-3 space-y-2 animate-in fade-in">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-amber-500 flex items-center gap-1">
                          <span>✨</span>
                          <span>¿Qué variedad / opción deseas para "{variantPickingMod.label}"?</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setVariantPickingMod(null)}
                          className="text-[10px] text-slate-400 hover:text-white"
                        >
                          Cancelar
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto no-scrollbar">
                        {(variantPickingMod.allowedIngredientIds && variantPickingMod.allowedIngredientIds.length > 0
                          ? variantPickingMod.allowedIngredientIds
                          : ingredients.filter(i => i.category === 'helados').map(i => i.id)
                        ).map(ingId => {
                          const info = getFlavorInfo(ingId);
                          return (
                            <button
                              key={ingId}
                              type="button"
                              disabled={!info.isAvailable}
                              onClick={() => handleSelectModifierVariant(variantPickingMod, ingId)}
                              className={`p-2 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-0.5 ${
                                !info.isAvailable
                                  ? isLight
                                    ? 'opacity-40 cursor-not-allowed bg-slate-100 border-slate-300 text-slate-400'
                                    : 'opacity-40 cursor-not-allowed bg-slate-800 border-slate-700'
                                  : isLight
                                  ? 'bg-white hover:bg-amber-500 hover:text-white border-amber-300 text-slate-800'
                                  : 'bg-slate-900 hover:bg-amber-500 hover:text-slate-950 border-amber-500/30 text-slate-200'
                              }`}
                            >
                              <span className="text-base">{info.emoji}</span>
                              <span className="text-[11px] font-bold truncate max-w-full">{info.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeProductForModal.quickModifiers.map(mod => {
                      const isSelected = tempModifiers.some(m => m.id === mod.id);
                      const selectedVariant = tempModifiers.find(m => m.id === mod.id);

                      // Buscar topping maestro asociado para validar stock
                      const masterTop = mod.toppingMasterId
                        ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                        : toppingsMaster.find(t => t.name.toLowerCase() === mod.label.toLowerCase());

                      const isExclude = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';
                      const hasVariants = !isExclude && Boolean(mod.hasVariants || masterTop?.hasVariants);
                      const targetIngId = selectedVariant?.selectedVariantIngredientId || mod.ingredientId || masterTop?.ingredientId;
                      const linkedIng = targetIngId ? ingredients.find(i => i.id === targetIngId) : null;
                      const isLowStock =
                        !isExclude &&
                        linkedIng &&
                        (linkedIng.stock <= 0 || linkedIng.stock < (masterTop?.portionQuantity || 0.001));

                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => toggleModalModifier(mod)}
                          className={'p-3 rounded-xl border text-left flex items-center justify-between transition-all ' +
                            (isSelected
                              ? isExclude
                                ? 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-200 shadow-md ring-1 ring-rose-500'
                                : 'bg-orange-500/20 border-orange-500 text-orange-600 dark:text-orange-200 shadow-md ring-1 ring-orange-500'
                              : isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-700 hover:border-slate-400'
                              : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:border-slate-500')}
                        >
                          <div className="flex-1 pr-2">
                            <div className="text-xs font-bold flex items-center gap-1">
                              <span>{isExclude ? `🚫 ${mod.label}` : selectedVariant?.label || mod.label}</span>
                              {hasVariants && !selectedVariant && (
                                <span className="text-[9px] bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 px-1 rounded font-mono">🍨 [Elige sabor]</span>
                              )}
                            </div>
                            <div className={`text-[11px] font-mono font-semibold ${isExclude ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'}`}>
                              {isExclude
                                ? 'Exclusión (No descuenta stock)'
                                : mod.priceDelta > 0
                                ? `+S/ ${mod.priceDelta.toFixed(2)}`
                                : 'Sin recargo'}
                            </div>
                            {isLowStock && (
                              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20">
                                <AlertTriangle className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                                <span>Kárdex: {linkedIng?.stock.toFixed(2)} {linkedIng?.unit}</span>
                              </div>
                            )}
                          </div>
                          <div className={'w-5 h-5 rounded-md border flex items-center justify-center text-xs font-bold shrink-0 ' + (isSelected ? (isExclude ? 'bg-rose-500 border-rose-500 text-white' : 'bg-orange-500 border-orange-500 text-white') : 'border-slate-400')}>
                            {isSelected ? '✓' : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 4. NOTA LIBRE PARA BARRA / COCINA */}
              <div className="mb-3">
                <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">
                  📝 Nota rápida para barra / cocina (opcional)
                </label>
                <input
                  type="text"
                  value={tempItemNote}
                  onChange={e => setTempItemNote(e.target.value)}
                  placeholder="Ej. Poco hielo, bien dorado, servir primero..."
                  maxLength={90}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900'
                      : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>
            </div>

            {/* Footer del Modal con Total Calculado y Botones */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 mt-2">
              <div className="flex items-center justify-between mb-3 px-1">
                <span className="text-xs font-bold text-slate-400">Total a Pagar Ítem:</span>
                <span className="text-xl font-mono font-black text-emerald-600 dark:text-emerald-400">
                  S/ {(
                    activeProductForModal.price +
                    tempModifiers.reduce((acc, m) => acc + m.priceDelta, 0) +
                    (activeProductForModal.servingOptions?.find(s => s.id === tempServingSelection)?.priceDelta || 0)
                  ).toFixed(2)}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveProductForModal(null);
                    setVariantPickingMod(null);
                  }}
                  className="flex-1 py-3 rounded-2xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmModalAdd}
                  className="flex-1 py-3 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white font-black text-xs shadow-lg shadow-orange-600/30 active:scale-95 transition-all"
                >
                  Añadir al Ticket
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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

      {/* MODAL UNIR MESAS DEL SALÓN */}
      {showMergeModal && (() => {
        const physicalUnmerged = tables.filter(t => !t.tableId.startsWith('llevar') && !t.mergedParentId);
        const primaryObj = physicalUnmerged.find(t => t.tableId === mergePrimaryId) || physicalUnmerged[0];
        const secondaryCandidates = physicalUnmerged.filter(t => t.tableId !== primaryObj?.tableId);

        const getBaseName = (tid: string) => tablesConfig.find(tc => tc.id === tid)?.numberName || tid;
        const previewIds = primaryObj
          ? [primaryObj.tableId, ...(primaryObj.mergedChildren || []), ...mergeSecondaryIds].filter(
              (id, idx, arr) => arr.indexOf(id) === idx
            )
          : [];
        const previewName = previewIds.map(id => getBaseName(id)).join(' + ');
        const previewCap = previewIds.reduce((sum, tid) => {
          const cfg = tablesConfig.find(tc => tc.id === tid);
          return sum + (cfg?.capacity || 4);
        }, 0);

        return (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div
              className={`border rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4 ${
                isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
              }`}
            >
              <div className={`flex items-start justify-between pb-3 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                <div>
                  <span className="text-[10px] font-mono uppercase font-bold text-orange-500 tracking-wider">
                    Agrupación Temporal en Salón
                  </span>
                  <h3 className="text-base font-black flex items-center gap-2 mt-0.5">
                    <Link2 className="w-4 h-4 text-orange-500" />
                    <span>Unir Mesas del Salón</span>
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMergeModal(false)}
                  className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${
                    isLight ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  ✕
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className={`text-[11px] font-black uppercase tracking-wider block mb-1.5 ${
                    isLight ? 'text-slate-700' : 'text-slate-300'
                  }`}>
                    1. Mesa Principal (donde queda la cuenta)
                  </label>
                  <select
                    value={primaryObj?.tableId || ''}
                    onChange={e => {
                      const nextPrimary = e.target.value;
                      setMergePrimaryId(nextPrimary);
                      setMergeSecondaryIds(prev => prev.filter(id => id !== nextPrimary));
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold border ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  >
                    {physicalUnmerged.map(tbl => (
                      <option key={tbl.tableId} value={tbl.tableId}>
                        {tbl.tableName} ({tbl.items.length > 0 ? `${tbl.items.length} ítems · S/ ${tbl.total.toFixed(2)}` : 'Libre'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={`text-[11px] font-black uppercase tracking-wider block mb-1.5 ${
                    isLight ? 'text-slate-700' : 'text-slate-300'
                  }`}>
                    2. Selecciona las mesas a anexar
                  </label>
                  <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                    {secondaryCandidates.map(tbl => {
                      const isSelected = mergeSecondaryIds.includes(tbl.tableId);
                      const hasItems = tbl.items.length > 0;
                      return (
                        <button
                          key={tbl.tableId}
                          type="button"
                          onClick={() => {
                            setMergeSecondaryIds(prev =>
                              prev.includes(tbl.tableId)
                                ? prev.filter(id => id !== tbl.tableId)
                                : [...prev, tbl.tableId]
                            );
                          }}
                          className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            isSelected
                              ? isLight
                                ? 'bg-orange-100 border-orange-500 text-orange-950 ring-2 ring-orange-400/40'
                                : 'bg-orange-500/20 border-orange-500 text-orange-100 ring-2 ring-orange-500/30'
                              : isLight
                              ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
                              : 'bg-slate-950/70 hover:bg-slate-800 border-slate-800 text-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-black truncate">{tbl.tableName}</span>
                            <span className={`w-4 h-4 rounded-md border flex items-center justify-center text-[10px] font-black shrink-0 ${
                              isSelected
                                ? 'bg-orange-500 border-orange-600 text-white'
                                : isLight
                                ? 'bg-white border-slate-300'
                                : 'bg-slate-900 border-slate-700'
                            }`}>
                              {isSelected ? '✓' : ''}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-1 font-mono ${
                            hasItems ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-slate-400'
                          }`}>
                            {hasItems ? `${tbl.items.length} ítems (se consolidan)` : 'Libre'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {mergeSecondaryIds.length > 0 && primaryObj && (
                  <div className={`p-3 rounded-2xl border space-y-1 ${
                    isLight ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  }`}>
                    <div className="text-xs font-black flex items-center justify-between gap-2">
                      <span>Resultado: {previewName}</span>
                      <span className="font-mono text-[11px] shrink-0">{previewCap} pers.</span>
                    </div>
                    <p className="text-[11px] opacity-85">
                      Al cobrar o liberar la mesa, volverán a separarse automáticamente a su forma original.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowMergeModal(false)}
                  className={`flex-1 py-2.5 rounded-xl font-bold text-xs ${
                    isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!primaryObj || mergeSecondaryIds.length === 0}
                  onClick={() => {
                    if (primaryObj && mergeSecondaryIds.length > 0) {
                      mergeTables(primaryObj.tableId, mergeSecondaryIds);
                      setShowMergeModal(false);
                      setPosViewMode('order');
                    }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs shadow"
                >
                  Confirmar Unión ({mergeSecondaryIds.length + 1})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <PosCheckoutModal
        isOpen={Boolean(checkoutModalMethod)}
        onClose={() => setCheckoutModalMethod(null)}
        table={activeTable}
        initialMethod={checkoutModalMethod || 'efectivo'}
        autoDisposablesCharge={autoDisposablesCharge}
        isLight={isLight}
        onConfirm={(method, options, openReceiptAfter) => {
          const isPartialSplit = Boolean(
            options.splitItemIds &&
              options.splitItemIds.length > 0 &&
              options.splitItemIds.length < activeTable.items.length
          );
          const createdOrder = checkoutAndCloseTable(activeTable.tableId, method, options);
          setCheckoutModalMethod(null);
          try {
            confetti({ particleCount: 50, spread: 70, origin: { y: 0.85 } });
          } catch {
            // ignore confetti error
          }
          if (openReceiptAfter) {
            setTicketModalState({ order: createdOrder });
          } else if (!isPartialSplit) {
            setPosViewMode('tables');
          }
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
        onClose={() => setTicketModalState(null)}
        companyConfig={companyConfig}
        order={ticketModalState?.order || null}
        tablePreview={activeTable}
        autoDisposablesCharge={autoDisposablesCharge}
      />
    </div>
  );
};