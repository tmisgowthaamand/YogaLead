const socket = io();
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const leadsBody = document.getElementById('leads-body');
const progressBar = document.getElementById('page-progress');

function setProgress(percent) {
    if (progressBar) progressBar.style.width = `${percent}%`;
    if (percent === 100) {
        setTimeout(() => { if (progressBar) progressBar.style.width = '0%'; }, 500);
    }
}

// Tab Switching Logic
document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;

        // Update nav
        document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        // Update Views
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
        document.getElementById(`${tab}-view`).classList.add('active');

        if (tab === 'dashboard') fetchLeads();
        if (tab === 'leads') fetchFullLeads();
        if (tab === 'settings') fetchSettings();
    });
});

// Settings Logic
const settingsForm = document.getElementById('settings-form');
async function fetchSettings() {
    const res = await fetch('/api/settings');
    const settings = await res.json();
    for (const [key, value] of Object.entries(settings)) {
        const input = settingsForm.querySelector(`[name="${key}"]`);
        if (input) input.value = value;
    }
}

settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(settingsForm);
    const data = Object.fromEntries(formData.entries());

    const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    });

    if (res.ok) alert('Settings saved successfully! 🙏');
});

// Full Leads View Logic
async function fetchFullLeads() {
    const res = await fetch('/api/leads');
    const leads = await res.json();
    renderFullLeads(leads);
}

function renderFullLeads(leads) {
    const body = document.getElementById('full-leads-body');
    body.innerHTML = leads.map(lead => `
        <tr>
            <td>
                <strong>${lead.name || 'Student'}</strong><br>
                <small>${lead.id.split('@')[0]}</small>
            </td>
            <td>
                <div class="lead-details">
                    <span>${lead.course_interest || '-'}</span> | 
                    <span>${lead.timeline || '-'}</span>
                </div>
            </td>
            <td>${lead.experience_level || '-'}</td>
            <td><span class="badge ${getStatusClass(lead)}">${getStatusText(lead)}</span></td>
            <td>
                <button class="action-btn chat-trigger" data-id="${lead.id}" data-name="${lead.name || 'Student'}">
                    <i class="fa-regular fa-comment-dots"></i> Chat
                </button>
            </td>
        </tr>
    `).join('');
}

// Search Filter
document.getElementById('lead-search').addEventListener('input', (e) => {
    const term = e.target.value.toLowerCase();
    const rows = document.querySelectorAll('#full-leads-body tr');
    rows.forEach(row => {
        const text = row.innerText.toLowerCase();
        row.style.display = text.includes(term) ? '' : 'none';
    });
});

// Existing Socket & Leads Events
socket.on('bot_status', (status) => {
    if (status === 'ready') {
        statusDot.classList.add('ready');
        statusText.innerText = 'Meta Cloud API Live';
    }
});

socket.on('new_message', () => {
    fetchLeads(); // Refresh table on new messages
});

// Fetch Leads
async function fetchLeads() {
    setProgress(30);
    const res = await fetch('/api/leads');
    setProgress(70);
    const leads = await res.json();
    setProgress(100);

    // Update Stats
    document.getElementById('total-leads').innerText = leads.length;
    document.getElementById('enrolled-count').innerText = leads.filter(l => l.enrolled).length;

    // Course Wise Breakdown
    const p200 = leads.filter(l => l.course_interest === '200H' && l.enrolled).length;
    const p300 = leads.filter(l => l.course_interest === '300H' && l.enrolled).length;
    const pRetreat = leads.filter(l => l.course_interest === 'Retreat' && l.enrolled).length;

    document.getElementById('paid-200h').innerText = p200;
    document.getElementById('unpaid-200h').innerText = leads.filter(l => l.course_interest === '200H' && !l.enrolled).length;

    document.getElementById('paid-300h').innerText = p300;
    document.getElementById('unpaid-300h').innerText = leads.filter(l => l.course_interest === '300H' && !l.enrolled).length;

    document.getElementById('paid-retreat').innerText = pRetreat;
    document.getElementById('unpaid-retreat').innerText = leads.filter(l => l.course_interest === 'Retreat' && !l.enrolled).length;

    // Estimate Revenue (Deposits)
    const totalRev = (p200 * 200) + (p300 * 300) + (pRetreat * 100);
    document.getElementById('est-revenue').innerText = `₹${totalRev.toLocaleString()}`;

    // Update Table
    if (leadsBody) {
        if (leads.length === 0) {
            leadsBody.innerHTML = '<tr><td colspan="6" class="loading">No leads found yet.</td></tr>';
        } else {
            leadsBody.innerHTML = leads.map(lead => `
                <tr class="animate-fadeIn">
                    <td>
                        <div class="lead-info">
                            <strong>${lead.name || 'Unknown'}</strong><br>
                            <small>${lead.id.split('@')[0]}</small>
                        </div>
                    </td>
                    <td>
                        ${lead.course_interest || '-'} 
                        ${lead.enrolled ? '<span class="status-dot paid"></span>' : '<span class="status-dot pending"></span>'}
                    </td>
                    <td>${lead.experience_level || '-'}</td>
                    <td>${lead.timeline || '-'}</td>
                    <td>
                        <span class="badge ${getStatusClass(lead)}">
                            ${getStatusText(lead)}
                        </span>
                    </td>
                    <td>
                        <button class="action-btn chat-trigger" data-id="${lead.id}" data-name="${lead.name || 'Unknown'}">
                            <i class="fa-regular fa-comment-dots"></i> Chat
                        </button>
                    </td>
                </tr>
            `).join('');
        }
    }
}

function showSkeletons() {
    if (leadsBody) {
        leadsBody.innerHTML = Array(5).fill(0).map(() => `
            <tr>
                <td><div class="skeleton skeleton-text" style="width: 120px"></div><div class="skeleton skeleton-text" style="width: 80px"></div></td>
                <td><div class="skeleton skeleton-text" style="width: 60px"></div></td>
                <td><div class="skeleton skeleton-text" style="width: 80px"></div></td>
                <td><div class="skeleton skeleton-text" style="width: 100px"></div></td>
                <td><div class="skeleton skeleton-text" style="width: 90px"></div></td>
                <td><div class="skeleton skeleton-text" style="width: 70px; height: 35px; border-radius: 10px"></div></td>
            </tr>
        `).join('');
    }
}

function getPaymentBadge(lead) {
    return lead.enrolled ?
        '<span class="mini-badge paid">Paid</span>' :
        '<span class="mini-badge pending">Pending</span>';
}

function getStatusClass(lead) {
    if (lead.handover_mode) return 'badge-handover';
    if (lead.enrolled) return 'badge-enrolled';
    if (lead.state === 'NURTURE') return 'badge-exploring';
    return '';
}

function getStatusText(lead) {
    if (lead.handover_mode) return 'Handover';
    if (lead.enrolled) return 'Enrolled';
    if (lead.state === 'NURTURE') return 'Nurturing';
    return lead.state;
}

// Initial Load
console.log('[App] Initializing Dashboard...');
showSkeletons();
initRevealObserver();
fetchLeads().catch(err => console.error('[App] Initial load failed:', err));

function initRevealObserver() {
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('visible');
            }
        });
    }, { threshold: 0.1 });

    document.querySelectorAll('.section-reveal').forEach(el => observer.observe(el));
}

document.getElementById('refresh-leads')?.addEventListener('click', fetchLeads);

// Chat Modal Logic
const modal = document.getElementById('chat-modal');
const closeModal = document.querySelector('.close-modal');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-msg');
let currentChatUserId = null;

closeModal.onclick = () => {
    modal.classList.add('hidden');
    currentChatUserId = null;
};

async function openChat(userId, userName) {
    currentChatUserId = userId;
    modal.classList.remove('hidden');
    document.getElementById('chat-user-name').innerText = `Chat with ${userName || userId}`;
    chatMessages.innerHTML = '<p class="loading">Loading messages...</p>';
    await fetchMessages(userId);
}

async function fetchMessages(userId) {
    if (!userId) return;
    const res = await fetch(`/api/chat/${userId}`);
    const messages = await res.json();

    chatMessages.innerHTML = messages.map(msg => `
        <div class="message ${msg.sender}">
            <div class="msg-bubble">
                ${msg.content}
                <small>${new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
            </div>
        </div>
    `).join('');
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

async function sendMessage() {
    const content = chatInput.value.trim();
    if (!content || !currentChatUserId) return;

    chatInput.value = '';
    const res = await fetch('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentChatUserId, content })
    });

    if (res.ok) {
        await fetchMessages(currentChatUserId);
    }
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendMessage();
});

// Real-time update if chat is open
socket.on('new_message', (data) => {
    fetchLeads();
    if (currentChatUserId === data.userId) {
        fetchMessages(currentChatUserId);
    }
});

// Event Delegation for Chat Buttons
document.addEventListener('click', (e) => {
    const btn = e.target.closest('.chat-trigger');
    if (btn) {
        const id = btn.dataset.id;
        const name = btn.dataset.name;
        openChat(id, name);
    }
});
