document.addEventListener('DOMContentLoaded', async () => {
    lucide.createIcons();
    await initDefaultSettings();
    await loadAdminData();
});

async function loadAdminData() {
    document.getElementById('adm-app-name').value = (await db.settings.get('appName'))?.value || 'StylePOS';
    document.getElementById('adm-currency').value = (await db.settings.get('currency'))?.value || 'Rs.';
    document.getElementById('adm-low-stock').value = (await db.settings.get('lowStockLimit'))?.value || 5;

    const features = (await db.settings.get('features'))?.value || {
        wholesale: true,
        ownmade: true,
        barcode: true,
        cloud: true
    };
    document.getElementById('feat-wholesale').checked = features.wholesale;
    document.getElementById('feat-ownmade').checked = features.ownmade;
    document.getElementById('feat-barcode').checked = features.barcode;
    document.getElementById('feat-cloud').checked = features.cloud;

    renderClientShops();
    renderLoginLogs();
}

async function saveBranding() {
    await db.settings.bulkPut([
        { key: 'appName', value: document.getElementById('adm-app-name').value.trim() || 'StylePOS' },
        { key: 'currency', value: document.getElementById('adm-currency').value.trim() || 'Rs.' },
        { key: 'lowStockLimit', value: Number(document.getElementById('adm-low-stock').value) || 5 }
    ]);
    alert('Branding & Defaults saved!');
}

async function saveFeatures() {
    const features = {
        wholesale: document.getElementById('feat-wholesale').checked,
        ownmade: document.getElementById('feat-ownmade').checked,
        barcode: document.getElementById('feat-barcode').checked,
        cloud: document.getElementById('feat-cloud').checked
    };
    await db.settings.put({ key: 'features', value: features });
    alert('Feature toggles saved!');
}

async function getClientShops() {
    return (await db.settings.get('clientShops'))?.value || [];
}

async function addClientShop() {
    const name = prompt('Enter Client Shop Name:');
    if (!name) return;
    const phone = prompt('Enter Owner Name / Phone:') || '-';
    const username = prompt('Set Login Username for this shop:') || name.toLowerCase().replace(/\s+/g, '');
    const password = prompt('Set Login Password for this shop:') || '1234';
    const plan = prompt('Plan (e.g., Basic, Pro, Lifetime):') || 'Pro';

    const clients = await getClientShops();
    clients.push({
        id: Date.now(),
        name,
        phone,
        username,
        password,
        plan,
        active: true
    });
    await db.settings.put({ key: 'clientShops', value: clients });
    renderClientShops();
}

async function changeClientPassword(id) {
    const clients = await getClientShops();
    const c = clients.find(x => x.id === id);
    if (!c) return;
    const newPass = prompt(`Enter new password for ${c.name} (Username: ${c.username || '-'}):`, c.password || '');
    if (newPass === null) return;
    c.password = newPass.trim() || c.password;
    await db.settings.put({ key: 'clientShops', value: clients });
    renderClientShops();
    alert('Shop password updated!');
}

async function toggleClientStatus(id) {
    const clients = await getClientShops();
    const c = clients.find(x => x.id === id);
    if (c) c.active = !c.active;
    await db.settings.put({ key: 'clientShops', value: clients });
    renderClientShops();
    renderLoginLogs();
}

async function deleteClientShop(id) {
    if (!confirm('Remove this client shop?')) return;
    let clients = await getClientShops();
    clients = clients.filter(x => x.id !== id);
    await db.settings.put({ key: 'clientShops', value: clients });
    renderClientShops();
    renderLoginLogs();
}

async function renderClientShops() {
    const clients = await getClientShops();
    const tbody = document.getElementById('admin-clients-body');
    if (clients.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-slate-400 text-xs">No client shops added yet.</td></tr>`;
        return;
    }
    tbody.innerHTML = clients.map(c => `
        <tr class="hover:bg-slate-50">
            <td class="py-2.5 px-3 font-medium text-slate-800">${c.name}</td>
            <td class="py-2.5 px-3 text-slate-600">${c.phone}</td>
            <td class="py-2.5 px-3 text-xs font-mono text-slate-700">${c.username || '-'} / ${c.password || '-'}</td>
            <td class="py-2.5 px-3"><span class="px-2 py-0.5 text-xs bg-indigo-50 text-indigo-700 rounded-full font-medium">${c.plan}</span></td>
            <td class="py-2.5 px-3">
                <span class="px-2 py-0.5 text-xs rounded-full font-medium ${c.active ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">
                    ${c.active ? 'Active' : 'Suspended'}
                </span>
            </td>
            <td class="py-2.5 px-3 text-right space-x-2">
                <button onclick="changeClientPassword(${c.id})" class="text-amber-600 hover:underline text-xs font-medium">Password</button>
                <button onclick="toggleClientStatus(${c.id})" class="text-indigo-600 hover:underline text-xs font-medium">${c.active ? 'Suspend' : 'Activate'}</button>
                <button onclick="deleteClientShop(${c.id})" class="text-rose-600 hover:underline text-xs font-medium">Delete</button>
            </td>
        </tr>
    `).join('');
}

async function renderLoginLogs() {
    const logs = (await db.settings.get('loginLogs'))?.value || [];
    const tbody = document.getElementById('admin-login-logs-body');
    if (logs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-slate-400 text-xs">No login activity recorded yet.</td></tr>`;
        return;
    }
    tbody.innerHTML = logs.map(l => `
        <tr class="hover:bg-slate-50">
            <td class="py-2.5 px-3 text-xs text-slate-600">${new Date(l.time).toLocaleString()}</td>
            <td class="py-2.5 px-3 font-medium text-slate-800">${l.username}</td>
            <td class="py-2.5 px-3 text-xs text-slate-500">${l.device || '-'}</td>
            <td class="py-2.5 px-3">
                <span class="px-2 py-0.5 text-xs rounded-full font-medium ${l.status === 'Success' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">
                    ${l.status}
                </span>
            </td>
        </tr>
    `).join('');
}

async function clearLoginLogs() {
    if (confirm('Clear all login activity logs?')) {
        await db.settings.put({ key: 'loginLogs', value: [] });
        renderLoginLogs();
    }
}
