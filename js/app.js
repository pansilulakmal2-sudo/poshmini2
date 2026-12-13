// Global State
let currentSaleMode = 'retail'; // 'retail' | 'wholesale'
let cart = []; // { productId, name, sku, size, color, source, costPrice, retailPrice, wholesalePrice, price, qty, maxStock }
let currentChartPeriod = 'daily';
let salesChartInstance = null;

// Format Currency
function fmt(num) {
    return 'Rs. ' + Number(num || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Initialize App
document.addEventListener('DOMContentLoaded', async () => {
    lucide.createIcons();
    document.getElementById('header-date').textContent = new Date().toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
    await initDefaultSettings();
    checkAuth();
    await refreshAll();

    // Event Listeners for Filters
    document.getElementById('pos-barcode-scan').addEventListener('keydown', handleBarcodeScan);
    document.getElementById('pos-search').addEventListener('input', renderPOSProducts);
    document.getElementById('pos-filter-source').addEventListener('change', renderPOSProducts);
    document.getElementById('pos-filter-category').addEventListener('change', renderPOSProducts);
    document.getElementById('pos-discount').addEventListener('input', renderCartTotals);

    document.getElementById('inv-search').addEventListener('input', renderInventory);
    document.getElementById('inv-filter-source').addEventListener('change', renderInventory);

    document.getElementById('sales-filter-type').addEventListener('change', renderSales);
    document.getElementById('sales-filter-date').addEventListener('change', renderSales);
});

async function refreshAll() {
    await Promise.all([
        renderPOSProducts(),
        populateCategoryFilter(),
        populateCustomerDropdown(),
        renderInventory(),
        renderSales(),
        renderSuppliers(),
        renderStockInHistory(),
        renderCustomers(),
        renderReports(),
        loadShopSettings(),
        checkLowStock()
    ]);
    lucide.createIcons();
}

// ==================== AUTH / LOGIN ====================
function checkAuth() {
    if (sessionStorage.getItem('stylepos_logged_in') === 'true') {
        document.getElementById('login-screen').classList.add('hidden');
    } else {
        document.getElementById('login-screen').classList.remove('hidden');
    }
}

async function handleLogin(e) {
    e.preventDefault();
    const user = document.getElementById('login-user').value.trim();
    const pass = document.getElementById('login-pass').value;
    const errEl = document.getElementById('login-error');

    const savedUser = (await db.settings.get('loginUser'))?.value || 'admin';
    const savedPass = (await db.settings.get('loginPass'))?.value || '1234';
    const clientShops = (await db.settings.get('clientShops'))?.value || [];

    // Check default/main admin OR any client shop created in Admin Panel
    const matchedClient = clientShops.find(c => c.username === user && c.password === pass);

    if (matchedClient) {
        if (!matchedClient.active) {
            await recordLoginLog(user, 'Suspended');
            errEl.textContent = 'This shop license is suspended. Contact Admin.';
            errEl.classList.remove('hidden');
            return;
        }
        await recordLoginLog(user, 'Success');
        await db.settings.put({ key: 'shopName', value: matchedClient.name });
        sessionStorage.setItem('stylepos_logged_in', 'true');
        errEl.classList.add('hidden');
        document.getElementById('login-pass').value = '';
        checkAuth();
        await loadShopSettings();
        return;
    }

    if (user === savedUser && pass === savedPass) {
        await recordLoginLog(user, 'Success');
        sessionStorage.setItem('stylepos_logged_in', 'true');
        errEl.classList.add('hidden');
        document.getElementById('login-pass').value = '';
        checkAuth();
    } else {
        await recordLoginLog(user, 'Failed');
        errEl.textContent = 'Invalid username or password!';
        errEl.classList.remove('hidden');
    }
}

async function recordLoginLog(username, status) {
    const existing = (await db.settings.get('loginLogs'))?.value || [];
    existing.unshift({
        username,
        status,
        time: new Date().toISOString(),
        device: navigator.platform || 'Browser'
    });
    await db.settings.put({ key: 'loginLogs', value: existing.slice(0, 100) });
}

function logout() {
    sessionStorage.removeItem('stylepos_logged_in');
    checkAuth();
}

async function saveLoginSettings() {
    const u = document.getElementById('set-login-user').value.trim();
    const p = document.getElementById('set-login-pass').value;
    if (!u || !p) {
        alert('Please enter both username and new password.');
        return;
    }
    await db.settings.bulkPut([
        { key: 'loginUser', value: u },
        { key: 'loginPass', value: p }
    ]);
    document.getElementById('set-login-pass').value = '';
    alert('Login credentials updated!');
}

// Navigation
function switchTab(tabId) {
    document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
    document.getElementById('view-' + tabId).classList.remove('hidden');

    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('bg-indigo-600', 'text-white');
        btn.classList.add('hover:bg-slate-800', 'hover:text-white');
    });
    const activeBtn = document.getElementById('nav-' + tabId);
    activeBtn.classList.add('bg-indigo-600', 'text-white');
    activeBtn.classList.remove('hover:bg-slate-800');

    const titles = {
        pos: 'POS Billing',
        inventory: 'Inventory (Own-Made & Supplier)',
        sales: 'Sales & Invoices',
        suppliers: 'Suppliers & Stock-In',
        customers: 'Customers',
        reports: 'Profit & Reports',
        settings: 'Backup & Settings'
    };
    document.getElementById('page-title').textContent = titles[tabId] || 'StylePOS';
    if (tabId === 'reports') renderReports();
}

// Modal Helpers
function openModal(id) {
    const m = document.getElementById(id);
    m.classList.remove('hidden');
    m.classList.add('flex');
}
function closeModal(id) {
    const m = document.getElementById(id);
    m.classList.add('hidden');
    m.classList.remove('flex');
}

// ==================== POS BILLING ====================
function setSaleMode(mode) {
    currentSaleMode = mode;
    const btnRetail = document.getElementById('btn-mode-retail');
    const btnWholesale = document.getElementById('btn-mode-wholesale');

    if (mode === 'retail') {
        btnRetail.className = 'py-1.5 text-sm font-semibold rounded-md bg-white text-indigo-600 shadow-sm transition';
        btnWholesale.className = 'py-1.5 text-sm font-semibold rounded-md text-slate-600 hover:text-slate-800 transition';
    } else {
        btnWholesale.className = 'py-1.5 text-sm font-semibold rounded-md bg-white text-indigo-600 shadow-sm transition';
        btnRetail.className = 'py-1.5 text-sm font-semibold rounded-md text-slate-600 hover:text-slate-800 transition';
    }

    // Update prices in cart
    cart.forEach(item => {
        item.price = mode === 'retail' ? item.retailPrice : item.wholesalePrice;
    });
    renderPOSProducts();
    renderCart();
}

async function populateCategoryFilter() {
    const products = await db.products.toArray();
    const cats = [...new Set(products.map(p => p.category).filter(Boolean))];
    const select = document.getElementById('pos-filter-category');
    const current = select.value;
    select.innerHTML = '<option value="all">All Categories</option>' +
        cats.map(c => `<option value="${c}">${c}</option>`).join('');
    if (cats.includes(current)) select.value = current;
}

async function populateCustomerDropdown() {
    const customers = await db.customers.toArray();
    const select = document.getElementById('pos-customer');
    select.innerHTML = '<option value="">Walk-in Customer</option>' +
        customers.map(c => `<option value="${c.id}">${c.name} (${c.type})</option>`).join('');
}

async function renderPOSProducts() {
    const search = document.getElementById('pos-search').value.toLowerCase();
    const sourceFilter = document.getElementById('pos-filter-source').value;
    const catFilter = document.getElementById('pos-filter-category').value;

    let products = await db.products.toArray();
    products = products.filter(p => {
        const matchSearch = !search ||
            p.name.toLowerCase().includes(search) ||
            (p.sku && p.sku.toLowerCase().includes(search)) ||
            (p.size && p.size.toLowerCase().includes(search)) ||
            (p.color && p.color.toLowerCase().includes(search));
        const matchSource = sourceFilter === 'all' || p.source === sourceFilter;
        const matchCat = catFilter === 'all' || p.category === catFilter;
        return matchSearch && matchSource && matchCat;
    });

    const grid = document.getElementById('pos-product-grid');
    if (products.length === 0) {
        grid.innerHTML = `<div class="col-span-full text-center py-12 text-slate-400 text-sm">No clothing items found. Add items in Inventory or load sample data in Settings.</div>`;
        return;
    }

    grid.innerHTML = products.map(p => {
        const price = currentSaleMode === 'retail' ? p.retailPrice : p.wholesalePrice;
        const badge = p.source === 'own'
            ? '<span class="px-1.5 py-0.5 text-[10px] font-medium bg-purple-100 text-purple-700 rounded">Own-Made</span>'
            : '<span class="px-1.5 py-0.5 text-[10px] font-medium bg-sky-100 text-sky-700 rounded">Supplier</span>';
        const outOfStock = p.stock <= 0;
        return `
            <div onclick="${outOfStock ? '' : `addToCart(${p.id})`}" class="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between transition ${outOfStock ? 'opacity-50 cursor-not-allowed' : 'hover:border-indigo-400 cursor-pointer'}">
                <div>
                    <div class="flex justify-between items-start gap-1 mb-1.5">
                        ${badge}
                        <span class="text-[11px] font-medium ${p.stock <= 5 ? 'text-amber-600' : 'text-slate-500'}">Qty: ${p.stock}</span>
                    </div>
                    <h4 class="font-semibold text-sm text-slate-800 leading-snug line-clamp-2">${p.name}</h4>
                    <p class="text-xs text-slate-500 mt-1">${p.size || '-'} • ${p.color || '-'}</p>
                </div>
                <div class="mt-3 pt-2 border-t border-slate-100 flex justify-between items-center">
                    <span class="font-bold text-indigo-600 text-sm">${fmt(price)}</span>
                    <span class="text-[10px] text-slate-400 uppercase">${currentSaleMode}</span>
                </div>
            </div>
        `;
    }).join('');
}

async function handleBarcodeScan(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = e.target.value.trim().toLowerCase();
    if (!code) return;

    const products = await db.products.toArray();
    const match = products.find(p => p.sku && p.sku.toLowerCase() === code);
    if (match) {
        await addToCart(match.id);
        e.target.value = '';
    } else {
        alert('Barcode not found: ' + e.target.value.trim());
        e.target.select();
    }
}

async function addToCart(productId) {
    const p = await db.products.get(productId);
    if (!p || p.stock <= 0) return;

    const existing = cart.find(c => c.productId === productId);
    if (existing) {
        if (existing.qty < p.stock) {
            existing.qty += 1;
        } else {
            alert('Not enough stock available!');
            return;
        }
    } else {
        cart.push({
            productId: p.id,
            name: p.name,
            sku: p.sku,
            size: p.size,
            color: p.color,
            source: p.source,
            costPrice: Number(p.costPrice),
            retailPrice: Number(p.retailPrice),
            wholesalePrice: Number(p.wholesalePrice),
            price: currentSaleMode === 'retail' ? Number(p.retailPrice) : Number(p.wholesalePrice),
            qty: 1,
            maxStock: p.stock
        });
    }
    renderCart();
}

function updateCartQty(index, delta) {
    const item = cart[index];
    const newQty = item.qty + delta;
    if (newQty <= 0) {
        cart.splice(index, 1);
    } else if (newQty > item.maxStock) {
        alert('Exceeds available stock!');
        return;
    } else {
        item.qty = newQty;
    }
    renderCart();
}

function clearCart() {
    cart = [];
    document.getElementById('pos-discount').value = 0;
    document.getElementById('pos-paid-amount').value = '';
    renderCart();
}

function renderCart() {
    const container = document.getElementById('pos-cart-items');
    if (cart.length === 0) {
        container.innerHTML = `<div class="text-center py-10 text-slate-400 text-sm">Cart is empty. Click items to add.</div>`;
    } else {
        container.innerHTML = cart.map((item, idx) => `
            <div class="flex items-center justify-between gap-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <div class="flex-1 min-w-0">
                    <p class="text-sm font-medium text-slate-800 truncate">${item.name}</p>
                    <p class="text-xs text-slate-500">${fmt(item.price)} x ${item.qty} = <span class="font-semibold text-slate-700">${fmt(item.price * item.qty)}</span></p>
                </div>
                <div class="flex items-center gap-1.5">
                    <button onclick="updateCartQty(${idx}, -1)" class="w-6 h-6 rounded bg-white border border-slate-300 text-slate-700 flex items-center justify-center hover:bg-slate-100">-</button>
                    <span class="text-xs font-semibold w-5 text-center">${item.qty}</span>
                    <button onclick="updateCartQty(${idx}, 1)" class="w-6 h-6 rounded bg-white border border-slate-300 text-slate-700 flex items-center justify-center hover:bg-slate-100">+</button>
                </div>
            </div>
        `).join('');
    }
    renderCartTotals();
}

function renderCartTotals() {
    const subtotal = cart.reduce((sum, i) => sum + (i.price * i.qty), 0);
    const discount = Number(document.getElementById('pos-discount').value) || 0;
    const total = Math.max(0, subtotal - discount);

    document.getElementById('pos-subtotal').textContent = fmt(subtotal);
    document.getElementById('pos-total').textContent = fmt(total);
}

async function completeSale() {
    if (cart.length === 0) {
        alert('Cart is empty!');
        return;
    }

    const subtotal = cart.reduce((sum, i) => sum + (i.price * i.qty), 0);
    const discount = Number(document.getElementById('pos-discount').value) || 0;
    const total = Math.max(0, subtotal - discount);
    const totalCost = cart.reduce((sum, i) => sum + (i.costPrice * i.qty), 0);
    const profit = total - totalCost;

    const customerId = document.getElementById('pos-customer').value;
    let customerName = 'Walk-in Customer';
    if (customerId) {
        const cust = await db.customers.get(Number(customerId));
        if (cust) customerName = cust.name;
    }

    const paymentMethod = document.getElementById('pos-payment-method').value;
    const paidAmount = Number(document.getElementById('pos-paid-amount').value) || total;
    const invoiceNo = 'INV-' + Date.now().toString().slice(-6);

    const saleRecord = {
        invoiceNo,
        date: new Date().toISOString(),
        saleType: currentSaleMode,
        customerId: customerId ? Number(customerId) : null,
        customerName,
        paymentMethod,
        subtotal,
        discount,
        total,
        paidAmount,
        totalCost,
        profit,
        items: cart.map(i => ({ ...i }))
    };

    await db.sales.add(saleRecord);

    // Deduct stock
    for (const item of cart) {
        const prod = await db.products.get(item.productId);
        if (prod) {
            await db.products.update(item.productId, { stock: Math.max(0, prod.stock - item.qty) });
        }
    }

    clearCart();
    await refreshAll();
    showReceipt(saleRecord);
}

async function showReceipt(sale) {
    const shopName = (await db.settings.get('shopName'))?.value || 'StylePOS';
    const shopPhone = (await db.settings.get('shopPhone'))?.value || '';
    const shopAddress = (await db.settings.get('shopAddress'))?.value || '';

    const html = `
        <div class="text-center border-b border-dashed border-slate-400 pb-2">
            <h2 class="font-bold text-sm uppercase">${shopName}</h2>
            <p>${shopAddress}</p>
            <p>Tel: ${shopPhone}</p>
        </div>
        <div class="border-b border-dashed border-slate-400 py-2 space-y-0.5">
            <div class="flex justify-between"><span>Invoice:</span><span>${sale.invoiceNo}</span></div>
            <div class="flex justify-between"><span>Date:</span><span>${new Date(sale.date).toLocaleString()}</span></div>
            <div class="flex justify-between"><span>Customer:</span><span>${sale.customerName}</span></div>
            <div class="flex justify-between"><span>Mode:</span><span class="uppercase">${sale.saleType}</span></div>
        </div>
        <table class="w-full text-left border-b border-dashed border-slate-400 py-2">
            <thead>
                <tr class="border-b border-slate-300">
                    <th class="py-1">Item</th>
                    <th class="py-1 text-center">Qty</th>
                    <th class="py-1 text-right">Amt</th>
                </tr>
            </thead>
            <tbody>
                ${sale.items.map(i => `
                    <tr>
                        <td class="py-1">${i.name}</td>
                        <td class="py-1 text-center">${i.qty}</td>
                        <td class="py-1 text-right">${(i.price * i.qty).toFixed(2)}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
        <div class="pt-1 space-y-1">
            <div class="flex justify-between"><span>Subtotal:</span><span>${fmt(sale.subtotal)}</span></div>
            <div class="flex justify-between"><span>Discount:</span><span>${fmt(sale.discount)}</span></div>
            <div class="flex justify-between font-bold text-sm"><span>TOTAL:</span><span>${fmt(sale.total)}</span></div>
            <div class="flex justify-between"><span>Paid (${sale.paymentMethod}):</span><span>${fmt(sale.paidAmount)}</span></div>
            <div class="flex justify-between"><span>Balance:</span><span>${fmt(Math.max(0, sale.paidAmount - sale.total))}</span></div>
        </div>
        <div class="text-center pt-3 border-t border-dashed border-slate-400">
            <p>Thank you for shopping with us!</p>
        </div>
    `;
    document.getElementById('receipt-print-area').innerHTML = html;
    openModal('modal-receipt');
}

// ==================== INVENTORY ====================
function toggleSourceFields() {
    const source = document.querySelector('input[name="prod-source"]:checked').value;
    if (source === 'own') {
        document.getElementById('fields-own').classList.remove('hidden');
        document.getElementById('fields-supplier').classList.add('hidden');
    } else {
        document.getElementById('fields-own').classList.add('hidden');
        document.getElementById('fields-supplier').classList.remove('hidden');
    }
}

function calcOwnCost() {
    const mat = Number(document.getElementById('prod-material-cost').value) || 0;
    const lab = Number(document.getElementById('prod-labor-cost').value) || 0;
    document.getElementById('prod-cost').value = (mat + lab).toFixed(2);
}

async function openProductModal(id = null) {
    const suppliers = await db.suppliers.toArray();
    document.getElementById('prod-supplier-id').innerHTML = '<option value="">-- Select Supplier --</option>' +
        suppliers.map(s => `<option value="${s.id}">${s.name}</option>`).join('');

    document.getElementById('form-product').reset();
    document.getElementById('prod-id').value = '';

    if (id) {
        const p = await db.products.get(id);
        document.getElementById('modal-product-title').textContent = 'Edit Clothing Item';
        document.getElementById('prod-id').value = p.id;
        document.getElementById('prod-name').value = p.name;
        document.getElementById('prod-sku').value = p.sku || '';
        document.getElementById('prod-category').value = p.category || '';
        document.getElementById('prod-size').value = p.size || '';
        document.getElementById('prod-color').value = p.color || '';
        document.querySelector(`input[name="prod-source"][value="${p.source}"]`).checked = true;
        toggleSourceFields();
        document.getElementById('prod-material-cost').value = p.materialCost || 0;
        document.getElementById('prod-labor-cost').value = p.laborCost || 0;
        document.getElementById('prod-supplier-id').value = p.supplierId || '';
        document.getElementById('prod-cost').value = p.costPrice;
        document.getElementById('prod-retail').value = p.retailPrice;
        document.getElementById('prod-wholesale').value = p.wholesalePrice;
        document.getElementById('prod-stock').value = p.stock;
    } else {
        document.getElementById('modal-product-title').textContent = 'Add Clothing Item';
        toggleSourceFields();
    }
    openModal('modal-product');
}

async function saveProduct(e) {
    e.preventDefault();
    const id = document.getElementById('prod-id').value;
    const source = document.querySelector('input[name="prod-source"]:checked').value;

    const data = {
        name: document.getElementById('prod-name').value.trim(),
        sku: document.getElementById('prod-sku').value.trim() || ('BC-' + Date.now().toString().slice(-6)),
        category: document.getElementById('prod-category').value.trim(),
        size: document.getElementById('prod-size').value.trim(),
        color: document.getElementById('prod-color').value.trim(),
        source,
        materialCost: source === 'own' ? Number(document.getElementById('prod-material-cost').value) || 0 : 0,
        laborCost: source === 'own' ? Number(document.getElementById('prod-labor-cost').value) || 0 : 0,
        supplierId: source === 'supplier' ? (Number(document.getElementById('prod-supplier-id').value) || null) : null,
        costPrice: Number(document.getElementById('prod-cost').value),
        retailPrice: Number(document.getElementById('prod-retail').value),
        wholesalePrice: Number(document.getElementById('prod-wholesale').value),
        stock: Number(document.getElementById('prod-stock').value)
    };

    if (id) {
        await db.products.update(Number(id), data);
    } else {
        await db.products.add(data);
    }
    closeModal('modal-product');
    await refreshAll();
}

async function deleteProduct(id) {
    if (confirm('Delete this clothing item?')) {
        await db.products.delete(id);
        await refreshAll();
    }
}

async function renderInventory() {
    const search = document.getElementById('inv-search').value.toLowerCase();
    const source = document.getElementById('inv-filter-source').value;

    let products = await db.products.toArray();
    products = products.filter(p => {
        const matchSearch = !search || p.name.toLowerCase().includes(search) || (p.sku && p.sku.toLowerCase().includes(search));
        const matchSource = source === 'all' || p.source === source;
        return matchSearch && matchSource;
    });

    const tbody = document.getElementById('inventory-table-body');
    tbody.innerHTML = products.map(p => `
        <tr class="hover:bg-slate-50">
            <td class="py-3 px-4">
                <div class="font-medium text-slate-800">${p.name}</div>
                <div class="text-xs text-slate-400">${p.sku || 'No SKU'} • ${p.category || 'Uncategorized'}</div>
            </td>
            <td class="py-3 px-4">
                ${p.source === 'own'
                    ? '<span class="px-2 py-0.5 text-xs bg-purple-100 text-purple-700 rounded-full font-medium">Own-Made</span>'
                    : '<span class="px-2 py-0.5 text-xs bg-sky-100 text-sky-700 rounded-full font-medium">Supplier</span>'}
            </td>
            <td class="py-3 px-4 text-slate-600">${p.size || '-'} / ${p.color || '-'}</td>
            <td class="py-3 px-4 text-right text-slate-600">${fmt(p.costPrice)}</td>
            <td class="py-3 px-4 text-right font-medium text-slate-800">${fmt(p.retailPrice)}</td>
            <td class="py-3 px-4 text-right font-medium text-indigo-600">${fmt(p.wholesalePrice)}</td>
            <td class="py-3 px-4 text-center">
                <span class="px-2 py-0.5 rounded-full text-xs font-semibold ${p.stock <= 5 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}">${p.stock}</span>
            </td>
            <td class="py-3 px-4 text-right space-x-2">
                <button onclick="openBarcodeModal(${p.id})" class="text-slate-700 hover:underline text-xs font-medium">Barcode</button>
                <button onclick="openProductModal(${p.id})" class="text-indigo-600 hover:underline text-xs font-medium">Edit</button>
                <button onclick="deleteProduct(${p.id})" class="text-rose-600 hover:underline text-xs font-medium">Delete</button>
            </td>
        </tr>
    `).join('');
}

async function openBarcodeModal(id) {
    const p = await db.products.get(id);
    if (!p) return;
    const shopName = (await db.settings.get('shopName'))?.value || 'StylePOS';
    const code = p.sku || ('ITEM-' + p.id);

    document.getElementById('bc-shop-name').textContent = shopName;
    document.getElementById('bc-item-name').textContent = p.name;
    document.getElementById('bc-item-meta').textContent = `${p.size || '-'} • ${p.color || '-'}`;
    document.getElementById('bc-item-price').textContent = `Retail: ${fmt(p.retailPrice)}`;

    JsBarcode('#bc-svg', code, {
        format: 'CODE128',
        width: 1.8,
        height: 45,
        displayValue: true,
        fontSize: 12,
        margin: 4
    });

    openModal('modal-barcode');
}

function printBarcodeTag() {
    const content = document.getElementById('barcode-print-area').outerHTML;
    const win = window.open('', '_blank', 'width=350,height=300');
    win.document.write(`<html><head><title>Print Barcode</title></head><body style="font-family:sans-serif;text-align:center;margin:10px;">${content}</body></html>`);
    win.document.close();
    win.focus();
    win.print();
    win.close();
}

async function checkLowStock() {
    const products = await db.products.toArray();
    const low = products.filter(p => p.stock <= 5).length;
    const badge = document.getElementById('low-stock-badge');
    if (low > 0) {
        badge.classList.remove('hidden');
        document.getElementById('low-stock-count').textContent = low;
    } else {
        badge.classList.add('hidden');
    }
}

// ==================== SALES HISTORY ====================
async function renderSales() {
    const typeFilter = document.getElementById('sales-filter-type').value;
    const dateFilter = document.getElementById('sales-filter-date').value;

    let sales = await db.sales.reverse().toArray();
    sales = sales.filter(s => {
        const matchType = typeFilter === 'all' || s.saleType === typeFilter;
        const matchDate = !dateFilter || s.date.startsWith(dateFilter);
        return matchType && matchDate;
    });

    const tbody = document.getElementById('sales-table-body');
    tbody.innerHTML = sales.map(s => `
        <tr class="hover:bg-slate-50">
            <td class="py-3 px-4 font-medium text-slate-800">${s.invoiceNo}</td>
            <td class="py-3 px-4 text-slate-600 text-xs">${new Date(s.date).toLocaleString()}</td>
            <td class="py-3 px-4 text-slate-700">${s.customerName}</td>
            <td class="py-3 px-4">
                <span class="px-2 py-0.5 text-xs rounded-full font-medium uppercase ${s.saleType === 'wholesale' ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-700'}">${s.saleType}</span>
            </td>
            <td class="py-3 px-4 text-slate-600">${s.paymentMethod}</td>
            <td class="py-3 px-4 text-right font-semibold text-slate-800">${fmt(s.total)}</td>
            <td class="py-3 px-4 text-right font-semibold text-emerald-600">${fmt(s.profit)}</td>
            <td class="py-3 px-4 text-right">
                <button onclick='showReceipt(${JSON.stringify(s).replace(/'/g, "&apos;")})' class="text-indigo-600 hover:underline text-xs font-medium">Receipt</button>
            </td>
        </tr>
    `).join('');
}

// ==================== SUPPLIERS & STOCK-IN ====================
function openSupplierModal() {
    openModal('modal-supplier');
}

async function saveSupplier(e) {
    e.preventDefault();
    await db.suppliers.add({
        name: document.getElementById('sup-name').value.trim(),
        phone: document.getElementById('sup-phone').value.trim(),
        address: document.getElementById('sup-address').value.trim()
    });
    e.target.reset();
    closeModal('modal-supplier');
    await refreshAll();
}

async function deleteSupplier(id) {
    if (confirm('Delete this supplier?')) {
        await db.suppliers.delete(id);
        await refreshAll();
    }
}

async function renderSuppliers() {
    const suppliers = await db.suppliers.toArray();
    const list = document.getElementById('suppliers-list');
    if (suppliers.length === 0) {
        list.innerHTML = `<p class="text-xs text-slate-400">No suppliers added yet.</p>`;
        return;
    }
    list.innerHTML = suppliers.map(s => `
        <div class="p-3 bg-slate-50 rounded-lg border border-slate-200 flex justify-between items-start">
            <div>
                <p class="font-medium text-sm text-slate-800">${s.name}</p>
                <p class="text-xs text-slate-500">${s.phone || ''} • ${s.address || ''}</p>
            </div>
            <button onclick="deleteSupplier(${s.id})" class="text-rose-500 hover:text-rose-700 text-xs">Delete</button>
        </div>
    `).join('');
}

async function openStockInModal() {
    const products = await db.products.toArray();
    document.getElementById('si-product').innerHTML = products.map(p => `<option value="${p.id}">${p.name} (Stock: ${p.stock})</option>`).join('');
    openModal('modal-stockin');
}

async function saveStockIn(e) {
    e.preventDefault();
    const productId = Number(document.getElementById('si-product').value);
    const qty = Number(document.getElementById('si-qty').value);
    const unitCost = Number(document.getElementById('si-cost').value);

    const prod = await db.products.get(productId);
    if (!prod) return;

    await db.products.update(productId, {
        stock: prod.stock + qty,
        costPrice: unitCost
    });

    await db.stockIns.add({
        date: new Date().toISOString(),
        productId,
        productName: prod.name,
        source: prod.source,
        qty,
        unitCost,
        totalCost: qty * unitCost
    });

    e.target.reset();
    closeModal('modal-stockin');
    await refreshAll();
}

async function renderStockInHistory() {
    const logs = await db.stockIns.reverse().toArray();
    const tbody = document.getElementById('stockin-table-body');
    tbody.innerHTML = logs.map(l => `
        <tr>
            <td class="py-2.5 px-3 text-xs text-slate-500">${new Date(l.date).toLocaleDateString()}</td>
            <td class="py-2.5 px-3 font-medium text-slate-800">${l.productName}</td>
            <td class="py-2.5 px-3 text-xs">${l.source === 'own' ? 'Own Production' : 'Supplier'}</td>
            <td class="py-2.5 px-3 text-right font-semibold text-emerald-600">+${l.qty}</td>
            <td class="py-2.5 px-3 text-right">${fmt(l.unitCost)}</td>
            <td class="py-2.5 px-3 text-right font-medium">${fmt(l.totalCost)}</td>
        </tr>
    `).join('');
}

// ==================== CUSTOMERS ====================
function openCustomerModal() {
    openModal('modal-customer');
}

async function saveCustomer(e) {
    e.preventDefault();
    await db.customers.add({
        name: document.getElementById('cust-name').value.trim(),
        phone: document.getElementById('cust-phone').value.trim(),
        type: document.getElementById('cust-type').value,
        notes: document.getElementById('cust-notes').value.trim()
    });
    e.target.reset();
    closeModal('modal-customer');
    await refreshAll();
}

async function deleteCustomer(id) {
    if (confirm('Delete this customer?')) {
        await db.customers.delete(id);
        await refreshAll();
    }
}

async function renderCustomers() {
    const customers = await db.customers.toArray();
    const tbody = document.getElementById('customers-table-body');
    tbody.innerHTML = customers.map(c => `
        <tr class="hover:bg-slate-50">
            <td class="py-3 px-4 font-medium text-slate-800">${c.name}</td>
            <td class="py-3 px-4 text-slate-600">${c.phone || '-'}</td>
            <td class="py-3 px-4">
                <span class="px-2 py-0.5 text-xs rounded-full font-medium uppercase ${c.type === 'wholesale' ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-700'}">${c.type}</span>
            </td>
            <td class="py-3 px-4 text-slate-500 text-xs">${c.notes || '-'}</td>
            <td class="py-3 px-4 text-right">
                <button onclick="deleteCustomer(${c.id})" class="text-rose-600 hover:underline text-xs font-medium">Delete</button>
            </td>
        </tr>
    `).join('');
}

// ==================== REPORTS ====================
async function renderReports() {
    const sales = await db.sales.toArray();
    const products = await db.products.toArray();

    let totalRev = 0, totalProfit = 0, retailRev = 0, wholesaleRev = 0;
    let ownProfit = 0, supplierProfit = 0;

    sales.forEach(s => {
        totalRev += s.total;
        totalProfit += s.profit;
        if (s.saleType === 'retail') retailRev += s.total;
        else wholesaleRev += s.total;

        (s.items || []).forEach(i => {
            const itemProfit = (i.price - i.costPrice) * i.qty;
            if (i.source === 'own') ownProfit += itemProfit;
            else supplierProfit += itemProfit;
        });
    });

    document.getElementById('rep-revenue').textContent = fmt(totalRev);
    document.getElementById('rep-profit').textContent = fmt(totalProfit);
    document.getElementById('rep-split').textContent = `Retail: ${fmt(retailRev)} | Wholesale: ${fmt(wholesaleRev)}`;
    document.getElementById('rep-source-profit').textContent = `Own: ${fmt(ownProfit)} | Supplier: ${fmt(supplierProfit)}`;

    const totalStockValue = products.reduce((sum, p) => sum + (p.costPrice * p.stock), 0);
    const ownCount = products.filter(p => p.source === 'own').reduce((sum, p) => sum + p.stock, 0);
    const supCount = products.filter(p => p.source === 'supplier').reduce((sum, p) => sum + p.stock, 0);

    document.getElementById('rep-inventory-summary').innerHTML = `
        <div class="p-3 bg-slate-50 rounded-lg border border-slate-200">
            <p class="text-xs text-slate-500">Total Stock Cost Value</p>
            <p class="text-lg font-bold text-slate-800 mt-1">${fmt(totalStockValue)}</p>
        </div>
        <div class="p-3 bg-purple-50 rounded-lg border border-purple-200">
            <p class="text-xs text-purple-700">Own-Made Units in Stock</p>
            <p class="text-lg font-bold text-purple-900 mt-1">${ownCount} pcs</p>
        </div>
        <div class="p-3 bg-sky-50 rounded-lg border border-sky-200">
            <p class="text-xs text-sky-700">Supplier Units in Stock</p>
            <p class="text-lg font-bold text-sky-900 mt-1">${supCount} pcs</p>
        </div>
    `;

    // Today, Month, Year totals
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthStr = now.toISOString().slice(0, 7);
    const yearStr = now.getFullYear().toString();

    let todayTotal = 0, monthTotal = 0, yearTotal = 0;
    sales.forEach(s => {
        if (s.date.startsWith(todayStr)) todayTotal += s.total;
        if (s.date.startsWith(monthStr)) monthTotal += s.total;
        if (s.date.startsWith(yearStr)) yearTotal += s.total;
    });

    document.getElementById('rep-today-sales').textContent = fmt(todayTotal);
    document.getElementById('rep-month-sales').textContent = fmt(monthTotal);
    document.getElementById('rep-year-sales').textContent = fmt(yearTotal);

    renderSalesChart(sales);
}

function setChartPeriod(period) {
    currentChartPeriod = period;
    ['daily', 'monthly', 'yearly'].forEach(p => {
        const btn = document.getElementById('chart-btn-' + p);
        if (p === period) {
            btn.className = 'px-3 py-1 text-xs font-semibold rounded-md bg-white text-indigo-600 shadow-sm';
        } else {
            btn.className = 'px-3 py-1 text-xs font-semibold rounded-md text-slate-600 hover:text-slate-800';
        }
    });
    db.sales.toArray().then(renderSalesChart);
}

function renderSalesChart(sales) {
    const ctx = document.getElementById('salesChart');
    if (!ctx) return;

    const grouped = {};
    sales.forEach(s => {
        const d = new Date(s.date);
        let key = '';
        if (currentChartPeriod === 'daily') {
            key = s.date.slice(0, 10);
        } else if (currentChartPeriod === 'monthly') {
            key = s.date.slice(0, 7);
        } else {
            key = d.getFullYear().toString();
        }
        if (!grouped[key]) grouped[key] = { rev: 0, profit: 0 };
        grouped[key].rev += s.total;
        grouped[key].profit += s.profit;
    });

    const labels = Object.keys(grouped).sort();
    const revData = labels.map(k => grouped[k].rev);
    const profitData = labels.map(k => grouped[k].profit);

    if (salesChartInstance) {
        salesChartInstance.destroy();
    }

    salesChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels.length ? labels : ['No Sales Yet'],
            datasets: [
                {
                    label: 'Revenue (Rs.)',
                    data: revData.length ? revData : [0],
                    backgroundColor: '#4f46e5',
                    borderRadius: 6
                },
                {
                    label: 'Profit (Rs.)',
                    data: profitData.length ? profitData : [0],
                    backgroundColor: '#10b981',
                    borderRadius: 6
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'top' }
            },
            scales: {
                y: { beginAtZero: true }
            }
        }
    });
}

// ==================== SETTINGS & BACKUP ====================
async function loadShopSettings() {
    document.getElementById('set-shop-name').value = (await db.settings.get('shopName'))?.value || '';
    document.getElementById('set-shop-phone').value = (await db.settings.get('shopPhone'))?.value || '';
    document.getElementById('set-shop-address').value = (await db.settings.get('shopAddress'))?.value || '';
    document.getElementById('set-sb-url').value = (await db.settings.get('sbUrl'))?.value || '';
    document.getElementById('set-sb-key').value = (await db.settings.get('sbKey'))?.value || '';
    document.getElementById('set-login-user').value = (await db.settings.get('loginUser'))?.value || 'admin';
}

async function saveSupabaseSettings() {
    await db.settings.bulkPut([
        { key: 'sbUrl', value: document.getElementById('set-sb-url').value.trim() },
        { key: 'sbKey', value: document.getElementById('set-sb-key').value.trim() }
    ]);
    alert('Supabase Cloud Config saved!');
}

async function syncWithSupabase() {
    const url = (await db.settings.get('sbUrl'))?.value;
    const key = (await db.settings.get('sbKey'))?.value;
    const statusEl = document.getElementById('sync-status');

    if (!url || !key) {
        alert('Please enter and save your Supabase URL and Anon Key first.');
        return;
    }
    if (!navigator.onLine) {
        statusEl.textContent = 'Offline — will sync when internet is back.';
        return;
    }

    try {
        statusEl.textContent = 'Syncing...';
        const sb = window.supabase.createClient(url, key);
        const tables = ['products', 'suppliers', 'customers', 'sales', 'stockIns'];

        for (const t of tables) {
            const localRows = await db[t].toArray();
            if (localRows.length > 0) {
                const { error: upErr } = await sb.from(t).upsert(localRows, { onConflict: 'id' });
                if (upErr) throw upErr;
            }
            const { data: remoteRows, error: downErr } = await sb.from(t).select('*');
            if (downErr) throw downErr;
            if (remoteRows && remoteRows.length > 0) {
                await db[t].bulkPut(remoteRows);
            }
        }

        await refreshAll();
        statusEl.textContent = 'Synced at ' + new Date().toLocaleTimeString();
    } catch (err) {
        console.error(err);
        statusEl.textContent = 'Sync failed: ' + (err.message || 'Check Supabase tables');
    }
}

async function closeShopForToday() {
    const todayStr = new Date().toISOString().slice(0, 10);
    const allSales = await db.sales.toArray();
    const todaySales = allSales.filter(s => s.date.startsWith(todayStr));

    const totalRevenue = todaySales.reduce((sum, s) => sum + s.total, 0);
    const totalProfit = todaySales.reduce((sum, s) => sum + s.profit, 0);
    const retailTotal = todaySales.filter(s => s.saleType === 'retail').reduce((sum, s) => sum + s.total, 0);
    const wholesaleTotal = todaySales.filter(s => s.saleType === 'wholesale').reduce((sum, s) => sum + s.total, 0);

    const closingRecord = {
        date: todayStr,
        closedAt: new Date().toISOString(),
        invoiceCount: todaySales.length,
        totalRevenue,
        totalProfit,
        retailTotal,
        wholesaleTotal,
        sales: todaySales
    };

    // Save daily closing record in Dexie settings
    await db.settings.put({ key: 'closing_' + todayStr, value: closingRecord });

    // Auto-download today's sales summary JSON
    const blob = new Blob([JSON.stringify(closingRecord, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Shop_Close_${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(url);

    // Auto-sync to Supabase if configured & online
    const sbUrl = (await db.settings.get('sbUrl'))?.value;
    const sbKey = (await db.settings.get('sbKey'))?.value;
    if (sbUrl && sbKey && navigator.onLine) {
        await syncWithSupabase();
    }

    alert(`Shop Closed for ${todayStr}!\n\nInvoices: ${todaySales.length}\nTotal Sales: ${fmt(totalRevenue)}\nNet Profit: ${fmt(totalProfit)}\n\nToday's report has been saved & downloaded.`);
}

async function saveShopSettings() {
    await db.settings.bulkPut([
        { key: 'shopName', value: document.getElementById('set-shop-name').value },
        { key: 'shopPhone', value: document.getElementById('set-shop-phone').value },
        { key: 'shopAddress', value: document.getElementById('set-shop-address').value }
    ]);
    alert('Shop details saved!');
}

async function exportBackup() {
    const data = {
        products: await db.products.toArray(),
        suppliers: await db.suppliers.toArray(),
        customers: await db.customers.toArray(),
        sales: await db.sales.toArray(),
        stockIns: await db.stockIns.toArray(),
        settings: await db.settings.toArray()
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `StylePOS_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

async function importBackup(e) {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const data = JSON.parse(text);

    if (confirm('This will replace current data with the backup. Continue?')) {
        await db.transaction('rw', db.products, db.suppliers, db.customers, db.sales, db.stockIns, db.settings, async () => {
            await db.products.clear();
            await db.suppliers.clear();
            await db.customers.clear();
            await db.sales.clear();
            await db.stockIns.clear();
            await db.settings.clear();

            if (data.products) await db.products.bulkAdd(data.products);
            if (data.suppliers) await db.suppliers.bulkAdd(data.suppliers);
            if (data.customers) await db.customers.bulkAdd(data.customers);
            if (data.sales) await db.sales.bulkAdd(data.sales);
            if (data.stockIns) await db.stockIns.bulkAdd(data.stockIns);
            if (data.settings) await db.settings.bulkAdd(data.settings);
        });
        await refreshAll();
        alert('Backup restored successfully!');
    }
}

async function loadDemoData() {
    if (confirm('Load sample clothing items, suppliers, and customers?')) {
        await seedSampleData();
        await refreshAll();
        alert('Sample data loaded! Check POS Billing and Inventory.');
    }
}
