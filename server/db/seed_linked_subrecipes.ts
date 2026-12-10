import { getDb, openEncryptedDatabase } from './database.js';
import { isVaultInitialized, unwrapVaultDek } from '../security/vaultService.js';
import type { BomItem, MenuConfig, Product } from '../../src/types/index.js';

interface SubrecipeSpec {
  id: string;
  sku: string;
  name: string;
  shortName: string;
  description: string;
  targetIngredientId: string;
  yieldUnit: 'kg' | 'L' | 'und';
  recipeBom: BomItem[];
}

const SUBRECIPES: SubrecipeSpec[] = [
  {
    id: 'rec-mix-waffle',
    sku: 'SUB-002',
    name: 'Mix Batido Waffles & Crepes',
    shortName: 'Mix Waffles',
    description: 'Premezcla líquida base para 1 L usada en Waffle Belga (WAF-01).',
    targetIngredientId: 'ing-mix-waffle',
    yieldUnit: 'L',
    recipeBom: [
      { ingredientId: 'ing-harina-trigo', quantity: 0.35, unit: 'kg', isDisposable: false },
      { ingredientId: 'ing-leche-entera', quantity: 0.50, unit: 'L', isDisposable: false },
      { ingredientId: 'ing-huevo-fresco', quantity: 2, unit: 'und', isDisposable: false },
      { ingredientId: 'ing-mantequilla', quantity: 0.06, unit: 'kg', isDisposable: false },
      { ingredientId: 'ing-azucar', quantity: 0.08, unit: 'kg', isDisposable: false }
    ]
  },
  {
    id: 'rec-fudge-chocolate',
    sku: 'SUB-003',
    name: 'Fudge de Chocolate Artesanal',
    shortName: 'Fudge Chocolate',
    description: 'Salsa base de fudge (1 kg) usada en HEL-05, HEL-02, WAF-01 y toppings.',
    targetIngredientId: 'ing-fudge-chocolate',
    yieldUnit: 'kg',
    recipeBom: [
      { ingredientId: 'ing-base-moka', quantity: 0.35, unit: 'kg', isDisposable: false },
      { ingredientId: 'ing-leche-entera', quantity: 0.55, unit: 'L', isDisposable: false },
      { ingredientId: 'ing-azucar', quantity: 0.25, unit: 'kg', isDisposable: false },
      { ingredientId: 'ing-mantequilla', quantity: 0.06, unit: 'kg', isDisposable: false }
    ]
  },
  {
    id: 'rec-pulpa-mixta',
    sku: 'SUB-001',
    name: 'Pulpa Congelada Surtida (Rescate)',
    shortName: 'Pulpa Surtida',
    description: 'Pulpa de rescate en bolsas por 1 kg para Jugo Surtido Especial (JUG-01) en KDS.',
    targetIngredientId: 'ing-pulpa-mixta',
    yieldUnit: 'kg',
    recipeBom: [
      { ingredientId: 'ing-papaya', quantity: 0.45, unit: 'kg', isDisposable: false },
      { ingredientId: 'ing-pina', quantity: 0.35, unit: 'kg', isDisposable: false },
      { ingredientId: 'ing-platano', quantity: 0.20, unit: 'kg', isDisposable: false },
      { ingredientId: 'ing-fresa', quantity: 0.15, unit: 'kg', isDisposable: false }
    ]
  },
  {
    id: 'rec-pulpa-papaya',
    sku: 'SUB-005',
    name: 'Pulpa Congelada de Papaya (Rescate)',
    shortName: 'Pulpa Papaya',
    description: 'Pulpa de papaya pelada y congelada (1 kg) para JUG-01 y JUG-02 en KDS.',
    targetIngredientId: 'ing-pulpa-papaya',
    yieldUnit: 'kg',
    recipeBom: [
      { ingredientId: 'ing-papaya', quantity: 1.20, unit: 'kg', isDisposable: false }
    ]
  },
  {
    id: 'rec-pulpa-fresa',
    sku: 'SUB-006',
    name: 'Pulpa Congelada de Fresa (Rescate)',
    shortName: 'Pulpa Fresa',
    description: 'Pulpa de fresa seleccionada (1 kg) para JUG-01 y rescate en WAF-01.',
    targetIngredientId: 'ing-pulpa-fresa',
    yieldUnit: 'kg',
    recipeBom: [
      { ingredientId: 'ing-fresa', quantity: 1.10, unit: 'kg', isDisposable: false }
    ]
  },
  {
    id: 'rec-pulpa-pina',
    sku: 'SUB-007',
    name: 'Pulpa Congelada de Piña (Rescate)',
    shortName: 'Pulpa Piña',
    description: 'Pulpa de piña Golden trozada (1 kg) para JUG-01 en KDS.',
    targetIngredientId: 'ing-pulpa-pina',
    yieldUnit: 'kg',
    recipeBom: [
      { ingredientId: 'ing-pina', quantity: 1.35, unit: 'kg', isDisposable: false }
    ]
  },
  {
    id: 'rec-pulpa-mango',
    sku: 'SUB-008',
    name: 'Pulpa Congelada de Mango (Rescate)',
    shortName: 'Pulpa Mango',
    description: 'Pulpa de mango Kent (1 kg) para topping extra y rescate KDS de WAF-01.',
    targetIngredientId: 'ing-pulpa-mango',
    yieldUnit: 'kg',
    recipeBom: [
      { ingredientId: 'ing-mango', quantity: 1.30, unit: 'kg', isDisposable: false }
    ]
  }
];

function seedLinkedSubrecipes() {
  if (isVaultInitialized()) {
    const secret = (process.env.VAULT_MASTER_PASSWORD || '').trim();
    if (!secret) {
      throw new Error('Bóveda cifrada: define VAULT_MASTER_PASSWORD en entorno para ejecutar este script CLI.');
    }
    openEncryptedDatabase(unwrapVaultDek(secret, 'master'));
  } else {
    throw new Error('Bóveda no inicializada todavía. Configura la bóveda primero al iniciar GastroERP.');
  }
  const db = getDb();
  const ingredientRows = db
    .prepare('SELECT id, cost_per_unit, unit FROM ingredients')
    .all() as Array<{ id: string; cost_per_unit: number; unit: string }>;

  const ingredientMap = new Map(ingredientRows.map(r => [r.id, r]));

  const menuRow = db
    .prepare('SELECT data FROM menu_config WHERE id = ?')
    .get('current') as { data: string } | undefined;

  if (!menuRow) {
    throw new Error('No se encontró menu_config con id="current" en SQLite.');
  }

  const menuConfig: MenuConfig = JSON.parse(menuRow.data);

  // Validar existencia estricta de insumos crudos del BOM y del insumo destino subreceta
  const productsToUpsert: Product[] = SUBRECIPES.map(spec => {
    if (!ingredientMap.has(spec.targetIngredientId)) {
      throw new Error(`Insumo destino faltante en ingredients: ${spec.targetIngredientId}`);
    }

    let computedCost = 0;
    for (const bomItem of spec.recipeBom) {
      const rawIng = ingredientMap.get(bomItem.ingredientId);
      if (!rawIng) {
        throw new Error(`Insumo BOM faltante en ingredients: ${bomItem.ingredientId} (subreceta ${spec.id})`);
      }
      computedCost += rawIng.cost_per_unit * bomItem.quantity;
    }

    return {
      id: spec.id,
      sku: spec.sku,
      name: spec.name,
      shortName: spec.shortName,
      description: spec.description,
      price: 0,
      targetCost: Number(computedCost.toFixed(2)),
      category: 'cat-subrecetas-base',
      recipeType: 'base',
      yieldUnit: spec.yieldUnit,
      isActive: true,
      ui: {
        color: 'purple',
        bgClass: 'bg-purple-500/10 hover:bg-purple-500/20',
        borderClass: 'border-purple-500/40',
        textClass: 'text-purple-300'
      },
      quickModifiers: [],
      recipeBom: spec.recipeBom
    };
  });

  const targetLine = menuConfig.lines.find(l => l.id === 'linea-caliente') || menuConfig.lines[0];
  if (!targetLine) {
    throw new Error('No hay líneas configuradas en menu_config.');
  }

  const subIds = new Set(productsToUpsert.map(p => p.id));

  // Remover copias previas en cualquier línea/categoría para evitar duplicados antes de insertar cat-subrecetas-base
  menuConfig.lines.forEach(line => {
    line.categories = line.categories.map(cat => ({
      ...cat,
      products: cat.products.filter(p => !subIds.has(p.id))
    }));
  });

  const existingSubCat = targetLine.categories.find(c => c.id === 'cat-subrecetas-base');
  if (existingSubCat) {
    existingSubCat.name = 'Subrecetas Base & Pre-elaborados';
    existingSubCat.icon = '🥣';
    existingSubCat.products = [
      ...existingSubCat.products,
      ...productsToUpsert
    ];
  } else {
    targetLine.categories.push({
      id: 'cat-subrecetas-base',
      name: 'Subrecetas Base & Pre-elaborados',
      icon: '🥣',
      products: productsToUpsert
    });
  }

  const tx = db.transaction(() => {
    db.prepare('INSERT OR REPLACE INTO menu_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
      'current',
      JSON.stringify(menuConfig)
    );

    const updateIngRecipe = db.prepare(
      'UPDATE ingredients SET recipe_id = ?, is_intermediate_recipe = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    );
    for (const spec of SUBRECIPES) {
      updateIngRecipe.run(spec.id, spec.targetIngredientId);
    }
  });

  tx();

  console.log(`✓ ${productsToUpsert.length} subrecetas base sembradas y enlazadas correctamente en SQLite.`);
  productsToUpsert.forEach(p => {
    console.log(`  - ${p.sku} (${p.id}): ${p.name} | Costo BOM: S/ ${p.targetCost.toFixed(2)}/${p.yieldUnit}`);
  });
}

seedLinkedSubrecipes();
