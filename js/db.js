// Initialize Dexie.js Database
const db = new Dexie('StylePOS_ClothingDB');

db.version(1).stores({
    products: '++id, name, sku, category, source, size, color, supplierId, stock',
    suppliers: '++id, name, phone',
    customers: '++id, name, phone, type',
    sales: '++id, invoiceNo, date, saleType, customerId, paymentMethod',
    stockIns: '++id, date, productId, source',
    settings: 'key'
});

// Default shop settings
async function initDefaultSettings() {
    const shopName = await db.settings.get('shopName');
    if (!shopName) {
        await db.settings.bulkPut([
            { key: 'shopName', value: 'My Clothing & Tailoring Shop' },
            { key: 'shopPhone', value: '077-1234567' },
            { key: 'shopAddress', value: 'Main Street, Colombo' }
        ]);
    }
}

// Load sample data for quick testing
async function seedSampleData() {
    const sup1 = await db.suppliers.add({
        name: 'Kandy Garments Wholesale',
        phone: '071-5551234',
        address: 'Kandy'
    });
    const sup2 = await db.suppliers.add({
        name: 'Pettah Textile Suppliers',
        phone: '077-8889990',
        address: 'Colombo 11'
    });

    await db.customers.bulkAdd([
        { name: 'Nimal Perera', phone: '077-2223344', type: 'retail', notes: 'Regular customer' },
        { name: 'Lanka Fashion House', phone: '071-9998877', type: 'wholesale', notes: 'Buys 20+ pcs' }
    ]);

    await db.products.bulkAdd([
        {
            name: 'Linen Casual Shirt',
            sku: 'OWN-SH-01',
            category: 'Shirts',
            size: 'L',
            color: 'White',
            source: 'own',
            materialCost: 950,
            laborCost: 450,
            costPrice: 1400,
            retailPrice: 2600,
            wholesalePrice: 2000,
            stock: 25
        },
        {
            name: 'Floral Summer Frock',
            sku: 'OWN-FR-02',
            category: 'Frocks',
            size: 'M',
            color: 'Pink',
            source: 'own',
            materialCost: 1100,
            laborCost: 600,
            costPrice: 1700,
            retailPrice: 3200,
            wholesalePrice: 2500,
            stock: 15
        },
        {
            name: 'Denim Jeans Slim Fit',
            sku: 'SUP-TR-01',
            category: 'Trousers',
            size: '32',
            color: 'Dark Blue',
            source: 'supplier',
            supplierId: sup1,
            materialCost: 0,
            laborCost: 0,
            costPrice: 2200,
            retailPrice: 3500,
            wholesalePrice: 2800,
            stock: 30
        },
        {
            name: 'Cotton Crew Neck T-Shirt',
            sku: 'SUP-TS-02',
            category: 'T-Shirts',
            size: 'XL',
            color: 'Black',
            source: 'supplier',
            supplierId: sup2,
            materialCost: 0,
            laborCost: 0,
            costPrice: 750,
            retailPrice: 1450,
            wholesalePrice: 1050,
            stock: 4
        }
    ]);
}
