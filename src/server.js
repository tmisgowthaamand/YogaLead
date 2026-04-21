import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import dotenv from 'dotenv';
import db from './db.js';
import { YogaBot } from './bot.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

await db.initDB();
const bot = new YogaBot(io);
io.emit('bot_status', 'ready');

// --- WHATSAPP CLOUD API WEBHOOKS ---

// Webhook Verification (for Meta Setup)
app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode && token) {
        if (mode === 'subscribe' && token === process.env.WEBHOOK_VERIFY_TOKEN) {
            console.log('WEBHOOK_VERIFIED');
            res.status(200).send(challenge);
        } else {
            res.sendStatus(403);
        }
    }
});

// Incoming Messages Webhook
app.post('/webhook', async (req, res) => {
    console.log('Incoming Webhook Message:', JSON.stringify(req.body, null, 2));
    try {
        await bot.handleWebhook(req.body);
        res.sendStatus(200);
    } catch (err) {
        console.error('Webhook Error:', err);
        res.sendStatus(500);
    }
});

// --- PAYMENT SUCCESS CALLBACK ---

app.get('/payment-success', async (req, res) => {
    const { userId, razorpay_payment_id, razorpay_payment_link_status } = req.query;

    console.log(`[Payment] Success received for ${userId}: ${razorpay_payment_id}`);

    if (userId) {
        try {
            // 1. Update User to Enrolled
            await db.updateUser(userId, { enrolled: 1, state: 'ENROLLED' });

            // 2. Send Congratulations on WhatsApp
            await bot.sendMessage(userId, `🙏 *NAMASTE - PAYMENT CONFIRMED!* \n\nWe have received your deposit successfully. Welcome to the *Patanjali International Yoga Foundation* family! 🧘‍♂️✨\n\n*What happens next?*\n1. You are now officially enrolled in the course.\n2. Our admissions team will contact you within 24 hours with the onboarding kit.\n3. We will share travel and visa guidance details in this chat.\n\nWe are honored to be part of your yoga journey! 🌿`);

            // 3. Notify Admin
            const adminMsg = `💰 *NEW ENROLLMENT!* \nStudent ID: ${userId}\nPayment ID: ${razorpay_payment_id || 'N/A'}`;
            const adminNumber = process.env.ADMIN_PHONE_NUMBER;
            if (adminNumber) {
                await bot.sendMessage(adminNumber.replace('+', ''), adminMsg);
            }

            // 4. Redirect back to WhatsApp
            const cleanAdminNumber = (process.env.ADMIN_PHONE_NUMBER || '').replace(/\D/g, '');
            const successText = encodeURIComponent(`Namaste! My payment was successful. Please guide me with the next steps for my yoga journey! 🧘‍♂️`);
            const waLink = `https://wa.me/${cleanAdminNumber}?text=${successText}`;

            res.send(`
                <html>
                    <head>
                        <title>Success | ${schoolName}</title>
                        <meta name="viewport" content="width=device-width, initial-scale=1.0">
                        <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600&family=Playfair+Display:wght@700&display=swap" rel="stylesheet">
                        <style>
                            @keyframes pulse { 0% { opacity: 0.6; transform: scale(1); } 50% { opacity: 1; transform: scale(1.1); } 100% { opacity: 0.6; transform: scale(1); } }
                            body { font-family: 'Outfit', sans-serif; text-align: center; padding: 60px 20px; background: #fdfdfd; color: #2c3e50; }
                            .card { max-width: 500px; margin: 0 auto; background: white; padding: 50px 40px; border-radius: 40px; box-shadow: 0 30px 100px rgba(74, 124, 89, 0.1); border: 1px solid #f0f0f0; }
                            .icon { font-size: 80px; margin-bottom: 25px; animation: pulse 2s infinite; }
                            h1 { font-family: 'Playfair Display', serif; color: #4a7c59; margin-bottom: 10px; font-size: 2.5rem; }
                            h2 { font-size: 1.4rem; color: #2c3e50; margin-bottom: 20px; font-weight: 500; }
                            p { color: #7f8c8d; line-height: 1.8; margin-bottom: 35px; font-size: 1.05rem; }
                            .status-box { background: #f8faf8; padding: 20px; border-radius: 20px; margin-bottom: 35px; border: 1px dashed #4a7c59; color: #4a7c59; font-weight: 600; font-size: 0.95rem; }
                            .btn { display: inline-block; padding: 18px 45px; background: #25D366; color: white; text-decoration: none; border-radius: 15px; font-weight: 600; transition: 0.3s; box-shadow: 0 4px 15px rgba(37, 211, 102, 0.3); }
                            .btn:hover { transform: translateY(-3px); box-shadow: 0 8px 25px rgba(37, 211, 102, 0.4); }
                            .ref { font-size: 0.8rem; color: #bdc3c7; margin-top: 30px; }
                        </style>
                    </head>
                    <body>
                        <div class="card">
                            <div class="icon">🧘‍♂️</div>
                            <h1>Namaste!</h1>
                            <h2>Payment Successful</h2>
                            <p>
                                Your deposit has been received. Your spot in the teacher training is now officially reserved with <strong>${schoolName}</strong>.
                            </p>
                            <div class="status-box">
                                Returning you to WhatsApp chat...
                            </div>
                            <a href="${waLink}" class="btn">
                                Open WhatsApp Now
                            </a>
                            <div class="ref">Ref: ${razorpay_payment_id || 'SUCCESS'}</div>
                        </div>
                        <script>
                            setTimeout(() => {
                                window.location.href = "${waLink}";
                            }, 3000);
                        </script>
                    </body>
                </html>
            `);
        } catch (err) {
            console.error('Payment Processing Error:', err);
            res.redirect('https://wa.me');
        }
    } else {
        res.redirect('https://wa.me');
    }
});

// --- ADMIN API ---

app.get('/api/leads', async (req, res) => {
    try {
        const leads = await db.getAllLeads();
        res.json(leads);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/chat/:userId', async (req, res) => {
    try {
        const messages = await db.getMessages(req.params.userId);
        res.json(messages);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/chat/send', async (req, res) => {
    const { userId, content } = req.body;
    try {
        await bot.sendMessage(userId, content);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/settings', async (req, res) => {
    try {
        const settings = await db.getSettings();
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/settings', async (req, res) => {
    try {
        const settings = req.body;
        for (const [key, value] of Object.entries(settings)) {
            await db.updateSettings(key, value);
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
    console.log(`
🚀 Patanjali MasterFlow is LIVE!
--------------------------------
Dashboard:   http://localhost:${PORT}
Webhook URL: ${process.env.PUBLIC_URL || 'Your Server URL'}/webhook
Verify Token: ${process.env.WEBHOOK_VERIFY_TOKEN}
--------------------------------
    `);
});
