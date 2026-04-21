import axios from 'axios';
import db from './db.js';
import { GoogleGenerativeAI } from '@google/generative-ai';
import Razorpay from 'razorpay';

export class YogaBot {
    constructor(io) {
        this.io = io;
        this.token = process.env.WHATSAPP_TOKEN;
        this.phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
        this.apiUrl = `https://graph.facebook.com/v21.0/${this.phoneId}/messages`;

        // AI Initialization
        if (process.env.GEMINI_API_KEY) {
            this.genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            this.model = this.genAI.getGenerativeModel({ model: "gemini-pro" });
        }

        // Razorpay Initialization
        if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
            this.razorpay = new Razorpay({
                key_id: process.env.RAZORPAY_KEY_ID,
                key_secret: process.env.RAZORPAY_KEY_SECRET,
            });
        }
    }

    async getSetting(key, fallback) {
        try {
            const settings = await db.getSettings();
            return settings[key] || process.env[key] || fallback;
        } catch (err) {
            return process.env[key] || fallback;
        }
    }

    // Method to handle incoming messages from the webhook
    async handleWebhook(body) {
        if (!body.entry || !body.entry[0].changes || !body.entry[0].changes[0].value.messages) {
            return;
        }

        const value = body.entry[0].changes[0].value;
        const message = value.messages[0];
        const contact = value.contacts ? value.contacts[0] : null;
        const userId = message.from;
        const userName = contact?.profile?.name || 'Student';

        let text = "";
        if (message.type === 'text') {
            text = message.text.body;
        } else if (message.type === 'interactive') {
            const interactive = message.interactive;
            if (interactive.type === 'button_reply') {
                text = interactive.button_reply.title;
            } else if (interactive.type === 'list_reply') {
                text = interactive.list_reply.title;
            }
        }

        console.log(`[Bot] Webhook received message from ${userId}: type=${message.type}, text="${text}"`);

        if (!text) return;

        let user = await db.getUser(userId);
        if (!user) {
            await db.createUser(userId, userName);
            user = await db.getUser(userId);
        }

        if (user.handover_mode) {
            this.io.emit('new_message', { userId, sender: 'user', content: text });
            await db.logMessage(userId, 'user', text);
            return;
        }

        await db.logMessage(userId, 'user', text);
        this.io.emit('new_message', { userId, sender: 'user', content: text });

        console.log(`[Bot] Processing flow for ${userId}: "${text}" (State: ${user.state})`);
        try {
            await this.handleFlow(userId, text, user);
        } catch (flowErr) {
            console.error('[Bot] Flow Handling Error:', flowErr);
        }
    }

    async sendMessage(userId, content) {
        try {
            await axios.post(this.apiUrl, {
                messaging_product: "whatsapp",
                to: userId,
                text: { body: content }
            }, {
                headers: { 'Authorization': `Bearer ${this.token}` }
            });

            await db.logMessage(userId, 'bot', content);
            this.io.emit('new_message', { userId, sender: 'bot', content });
            console.log(`[Bot] Message sent to ${userId}`);
        } catch (error) {
            console.error('[Bot] Message Error Details:', JSON.stringify(error.response?.data || error.message, null, 2));
        }
    }

    async sendButtons(userId, text, buttons) {
        try {
            await axios.post(this.apiUrl, {
                messaging_product: "whatsapp",
                to: userId,
                type: "interactive",
                interactive: {
                    type: "button",
                    body: { text: text },
                    action: {
                        buttons: buttons.map((b, i) => ({
                            type: "reply",
                            reply: { id: `btn_${i}`, title: b }
                        }))
                    }
                }
            }, {
                headers: { 'Authorization': `Bearer ${this.token}` }
            });
            await db.logMessage(userId, 'bot', `[Buttons] ${text}`);
            console.log(`[Bot] Buttons sent to ${userId}`);
        } catch (error) {
            console.error('[Bot] Buttons Error Details:', JSON.stringify(error.response?.data || error.message, null, 2));
        }
    }

    async sendUrlButton(userId, text, buttonLabel, url) {
        try {
            await axios.post(this.apiUrl, {
                messaging_product: "whatsapp",
                to: userId,
                type: "interactive",
                interactive: {
                    type: "cta_url",
                    body: { text: text },
                    action: {
                        name: "cta_url",
                        parameters: {
                            display_text: buttonLabel,
                            url: url
                        }
                    }
                }
            }, {
                headers: { 'Authorization': `Bearer ${this.token}` }
            });
            await db.logMessage(userId, 'bot', `[URL Button] ${text} -> ${url}`);
            console.log(`[Bot] URL Button sent to ${userId}`);
        } catch (error) {
            console.error('[Bot] URL Button Error Details:', JSON.stringify(error.response?.data || error.message, null, 2));
        }
    }

    async sendList(userId, header, body, buttonText, rows) {
        try {
            await axios.post(this.apiUrl, {
                messaging_product: "whatsapp",
                to: userId,
                type: "interactive",
                interactive: {
                    type: "list",
                    header: { type: "text", text: header },
                    body: { text: body },
                    action: {
                        button: buttonText,
                        sections: [{
                            title: "Options",
                            rows: rows.map((r, i) => ({
                                id: `list_${i}`,
                                title: r.title,
                                description: r.desc || ""
                            }))
                        }]
                    }
                }
            }, {
                headers: { 'Authorization': `Bearer ${this.token}` }
            });
            await db.logMessage(userId, 'bot', `[List] ${body}`);
            console.log(`[Bot] List sent to ${userId}`);
        } catch (error) {
            console.error('[Bot] List Error Details:', JSON.stringify(error.response?.data || error.message, null, 2));
        }
    }

    // Reuse existing handleFlow logic
    async handleFlow(userId, text, user) {
        const state = user.state;
        const input = text.trim();
        const lowInput = input.toLowerCase();

        // 1. GLOBAL COMMANDS (Greeting/Menu/Restart/Handover)
        if (lowInput === 'hi' || lowInput === 'hello' || lowInput === 'hey' || lowInput === 'menu' || lowInput === 'namaste') {
            await db.updateUser(userId, { state: 'MAIN_MENU' });
            await this.sendMainMenu(userId);
            return;
        }

        if (lowInput.includes('advisor') || lowInput.includes('talk to human')) {
            await db.updateUser(userId, { handover_mode: 1 });
            await this.sendMessage(userId, "I've alerted our team. An advisor will be with you shortly! 🙏");
            await this.notifyAdmin(userId, user.name);
            return;
        }

        if (lowInput.match(/price|cost|fees/)) {
            await this.sendButtons(userId, "🙏 Our program fees vary by course. Which one are you interested in?", ["200H TTC", "300H TTC", "Yoga Retreat"]);
            return;
        }

        switch (state) {
            case 'START':
            case 'MAIN_MENU':
                if (input.includes('200 HOUR')) await this.start200HFlow(userId);
                else if (input.includes('300 HOUR')) await this.start300HFlow(userId);
                else if (input.includes('RETREAT')) await this.startRetreatFlow(userId);
                else if (input.includes('EXPLORING')) await this.startExploringFlow(userId);
                else await this.sendMainMenu(userId);
                break;

            case '200H_INTRO':
                await db.updateUser(userId, { state: '200H_EXP' });
                await this.sendButtons(userId, "How would you describe your yoga experience?", ["Beginner", "Intermediate", "Advanced"]);
                break;

            case '200H_EXP':
                await db.updateUser(userId, { experience_level: input, state: '200H_TIMELINE' });
                await this.sendButtons(userId, "When are you planning to join?", ["1–2 Months", "3–6 Months", "Just Exploring"]);
                break;

            case '200H_TIMELINE':
                const timeline = input === 'Just Exploring' ? 'Exploring' : input;
                await db.updateUser(userId, { timeline, state: timeline === 'Exploring' ? 'NURTURE' : '200H_COUNTRY' });
                if (timeline === 'Exploring') {
                    await this.sendMessage(userId, "I understand! I'll send you our brochure and keep you updated. 🙏");
                    await this.sendMainMenu(userId);
                } else {
                    await this.sendMessage(userId, "Which country will you be travelling from?\nPlease type below.");
                }
                break;

            case '200H_COUNTRY':
                await db.updateUser(userId, { country: input, state: '200H_ACCOM' });
                await this.sendButtons(userId, "Will you require accommodation?", ["Private Room", "Shared Room"]);
                break;

            case '200H_ACCOM':
                await db.updateUser(userId, { accommodation_preference: input, state: '200H_OBJECTION' });
                await this.send200HRecommendation(userId);
                break;

            case '200H_OBJECTION':
                if (!await this.handle200HObjection(userId, input)) {
                    await this.handleFlow(userId, input, { ...user, state: 'OTHER' }); // Force AI fallback
                }
                break;

            // ── 300H TTC FLOW ──
            // MSG_300_02_ELIGIBILITY
            case '300H_ELIGIBILITY':
                if (input === 'Yes') {
                    await db.updateUser(userId, { state: '300H_INSTITUTE' });
                    // MSG_300_03_INSTITUTE
                    await this.sendMessage(userId, "Please share the name of your 200H institute.");
                } else {
                    await this.sendMessage(userId, "The 300H course requires a 200H certification. Let's start with our 200H program! 🌿");
                    await this.start200HFlow(userId);
                }
                break;

            // MSG_300_03 → MSG_300_04
            case '300H_INSTITUTE':
                await db.updateUser(userId, { teaching_experience: input, state: '300H_EXPERIENCE' });
                // MSG_300_04_EXPERIENCE
                await this.sendButtons(userId, "Teaching experience?", ["Less than 1 year", "1–3 years", "3+ years"]);
                break;

            // MSG_300_04 → MSG_300_05
            case '300H_EXPERIENCE':
                await db.updateUser(userId, { experience_level: input, state: '300H_TIMELINE' });
                // MSG_300_05_TIMELINE
                await this.sendButtons(userId, "When are you planning to join?", ["1–2 Months", "3–6 Months", "Exploring"]);
                break;

            // MSG_300_05 → MSG_300_06 or NURTURE
            case '300H_TIMELINE': {
                const t300 = input === 'Exploring' ? 'Exploring' : input;
                if (t300 === 'Exploring') {
                    await db.updateUser(userId, { timeline: t300, state: 'NURTURE' });
                    await this.sendMessage(userId, "No problem! I'll send you the advanced curriculum for review. 🙏");
                    await this.sendMainMenu(userId);
                } else {
                    await db.updateUser(userId, { timeline: t300, state: '300H_COUNTRY' });
                    // MSG_300_06_COUNTRY
                    await this.sendMessage(userId, "Which country are you travelling from?");
                }
                break;
            }

            // MSG_300_06 → MSG_300_07
            case '300H_COUNTRY':
                await db.updateUser(userId, { country: input, state: '300H_ACCOM' });
                // MSG_300_07_ACCOMMODATION
                await this.sendButtons(userId, "Accommodation required?", ["Yes", "No"]);
                break;

            // MSG_300_07 → MSG_300_08_BATCH
            case '300H_ACCOM':
                await db.updateUser(userId, { accommodation_preference: input, state: '300H_OBJECTION' });
                await this.send300HRecommendation(userId);
                break;

            case '300H_OBJECTION':
                if (!await this.handle300HObjection(userId, input)) {
                    await this.handleFlow(userId, input, { ...user, state: 'OTHER' });
                }
                break;

            // ── RETREAT FLOW ──
            // MSG_RET_01 → MSG_RET_02
            case 'RETREAT_DURATION':
                await db.updateUser(userId, { timeline: input, state: 'RETREAT_DATE' });
                // MSG_RET_02_DATE
                await this.sendMessage(userId, "Available Dates:\n\n📅 {Date_Options}\n\nPlease select one.");
                break;

            // MSG_RET_02 → MSG_RET_03
            case 'RETREAT_DATE':
                await db.updateUser(userId, { state: 'RETREAT_GROUP' });
                // MSG_RET_03_GROUP
                await this.sendButtons(userId, "Are you travelling:", ["Solo", "Couple", "Group"]);
                break;

            // MSG_RET_03 → MSG_RET_04
            case 'RETREAT_GROUP':
                await db.updateUser(userId, { state: 'RETREAT_COUNTRY' });
                // MSG_RET_04_COUNTRY
                await this.sendMessage(userId, "Which country are you travelling from?");
                break;

            // MSG_RET_04 → MSG_RET_05
            case 'RETREAT_COUNTRY':
                await db.updateUser(userId, { country: input, state: 'RETREAT_ROOM' });
                // MSG_RET_05_ROOM
                await this.sendButtons(userId, "Room preference:", ["Shared", "Private", "Deluxe"]);
                break;

            // MSG_RET_05 → MSG_RET_06_SUMMARY
            case 'RETREAT_ROOM':
                await db.updateUser(userId, { accommodation_preference: input, state: 'RETREAT_OBJECTION' });
                await this.sendRetreatRecommendation(userId);
                break;

            case 'RETREAT_OBJECTION':
                if (!await this.handleRetreatObjection(userId, input)) {
                    await this.handleFlow(userId, input, { ...user, state: 'OTHER' });
                }
                break;

            // ── EXPLORING FLOW ──
            // MSG_EXP_01_INTENT
            case 'EXPLORING_INTENT':
                if (input === 'Become a Teacher') await this.start200HFlow(userId);
                else if (input === 'Join a Retreat') await this.startRetreatFlow(userId);
                else if (input === 'Gathering Info' || input === 'Deepen Practice' || input === 'Deepen personal practice' || lowInput.includes('deepen') || lowInput.includes('info')) {
                    await db.updateUser(userId, { state: 'EXPLORING_HUB' });
                    // MSG_EXP_02_INFO_HUB
                    await this.sendMessage(userId, "About Us:\n\nLocated in Rishikesh, the Yoga Capital of the World, we offer traditional, immersive training.\n\nHow would you like to continue?");
                    await this.sendList(userId, "Info Hub", "Select an option below:", "VIEW OPTIONS", [
                        { title: "VIEW COURSES", desc: "SEE ALL PROGRAMS" },
                        { title: "VIEW RETREATS", desc: "SEE RETREAT OPTIONS" },
                        { title: "DOWNLOAD BROCHURE", desc: "GET PDF BROCHURE" },
                        { title: "SPEAK TO ADVISOR", desc: "TALK TO A HUMAN" }
                    ]);
                } else {
                    // Default: show info hub
                    await db.updateUser(userId, { state: 'EXPLORING_HUB' });
                    await this.sendMessage(userId, "About Us:\n\nLocated in Rishikesh, the Yoga Capital of the World, we offer traditional, immersive training.\n\nHow would you like to continue?");
                    await this.sendList(userId, "Info Hub", "Select an option below:", "VIEW OPTIONS", [
                        { title: "VIEW COURSES", desc: "SEE ALL PROGRAMS" },
                        { title: "VIEW RETREATS", desc: "SEE RETREAT OPTIONS" },
                        { title: "DOWNLOAD BROCHURE", desc: "GET PDF BROCHURE" },
                        { title: "SPEAK TO ADVISOR", desc: "TALK TO A HUMAN" }
                    ]);
                }
                break;

            // MSG_EXP_02 Hub Selections
            case 'EXPLORING_HUB':
                if (input === 'VIEW COURSES') {
                    await this.sendMainMenu(userId);
                } else if (input === 'VIEW RETREATS') {
                    await this.startRetreatFlow(userId);
                } else if (input === 'DOWNLOAD BROCHURE') {
                    // MSG_EXP_03_BROCHURE
                    await this.sendMessage(userId, "Here is our brochure:\n\n📄 {Brochure_Link}\n\nFeel free to ask any questions.");
                    await this.sendMainMenu(userId);
                } else if (input === 'SPEAK TO ADVISOR') {
                    await db.updateUser(userId, { handover_mode: 1 });
                    await this.sendMessage(userId, "I've alerted our team. An advisor will be with you shortly! 🙏");
                    await this.notifyAdmin(userId, user.name);
                } else {
                    await this.sendMainMenu(userId);
                }
                break;

            default:
                // Smart AI Assistant Fallback
                const aiReply = await this.getAISmartReply(input, user);
                await this.sendMessage(userId, aiReply + "\n\n_(Type 'menu' to see programs or 'advisor' for a human)_");
                break;
        }
    }

    async getAISmartReply(userInput, userData) {
        if (!this.model) return "Welcome! Type 'menu' to see our programs.";

        const prompt = `
            You are a helpful and spiritual Yoga School Assistant for 'Patanjali International Yoga Foundation'.
            A student named ${userData.name} asked: '${userInput}'
            
            Current student info:
            - Course Interest: ${userData.course_interest || 'General'}
            - Location: Rishikesh, India
            
            Guidelines:
            1. Answer the question warmly and professionally.
            2. If you don't know specific details (like exact prices not in '.env'), give a general encouraging answer and suggest they check the menu or speak to an advisor.
            3. Keep the response short and WhatsApp-friendly (max 2-3 sentences).
            4. Tone: Zen, empathetic, and professional.
        `;

        try {
            const result = await this.model.generateContent(prompt);
            const response = await result.response;
            return response.text();
        } catch (err) {
            return "Namaste! I'm here to help. Type 'menu' to see our yoga courses.";
        }
    }

    async createPaymentLink(userId, amount, description) {
        if (!this.razorpay) return "https://rzp.io/l/yoga-payment"; // Fallback if not configured

        try {
            // Using INR for all payments (UPI/Indian Cards/Netbanking).
            // This is the default currency for the school's courses in India.
            const name = await this.getSetting('SCHOOL_NAME', 'Patanjali International Yoga Foundation');
            const response = await this.razorpay.paymentLink.create({
                amount: amount * 100, // amount in the smallest currency unit (paise)
                currency: "INR",
                accept_partial: false,
                description: `${description} | ${name}`,
                customer: {
                    name: "Yoga Student",
                    contact: userId.replace('91', '').replace(/\D/g, ''), // Send clean number
                },
                callback_url: `${process.env.PUBLIC_URL}/payment-success?userId=${userId}`,
                callback_method: "get",
                notify: {
                    sms: true,
                    email: false
                },
                reminder_enable: true,
                notes: {
                    userId: userId
                }
            });
            return response.short_url;
        } catch (error) {
            console.error('Razorpay Error:', error);
            // Dynamic fallback based on course if link creation fails
            if (amount === 200) return process.env.DEPOSIT_LINK_200H || "https://rzp.io/l/yoga200h";
            if (amount === 300) return process.env.DEPOSIT_LINK_300H || "https://rzp.io/l/yoga300h";
            return process.env.DEPOSIT_LINK_RETREAT || "https://rzp.io/l/yogaretreat";
        }
    }

    async notifyAdmin(userId, userName) {
        const adminNumber = await this.getSetting('ADMIN_PHONE_NUMBER', process.env.ADMIN_PHONE_NUMBER);
        if (!adminNumber) return;

        const user = await db.getUser(userId);
        const aiInsight = await this.getAIInsight(user);

        const cleanAdmin = adminNumber.replace('+', '');
        const alert = `🚨 *HANDOVER REQUEST*\n\n*Student:* ${userName}\n*ID:* ${userId}\n\n*AI Summary:* \n${aiInsight}\n\n_Please take over the conversation!_`;

        try {
            await axios.post(this.apiUrl, {
                messaging_product: "whatsapp",
                to: cleanAdmin,
                text: { body: alert }
            }, {
                headers: { 'Authorization': `Bearer ${this.token}` }
            });
            console.log(`[Admin] Alert sent with AI insight for ${userName}`);
        } catch (error) {
            console.error('Admin Notification Error:', error.response?.data || error.message);
        }
    }

    async getAIInsight(userData) {
        if (!this.model) return "No AI config found.";

        const prompt = `
            Analyze this yoga student profile and provide a 2rd person summary for a school admissions officer.
            Student Name: ${userData.name}
            Course Interest: ${userData.course_interest || 'Unknown'}
            Experience Level: ${userData.experience_level || 'Unknown'}
            Timeline: ${userData.timeline || 'Unknown'}
            Country: ${userData.country || 'Unknown'}
            Accommodation: ${userData.accommodation_preference || 'Unknown'}
            Teaching Experience: ${userData.teaching_experience || 'None'}
            
            Keep the summary short, bullet-pointed, and highlight their likely 'vibe' or main concern for the admin to address.
        `;

        try {
            const result = await this.model.generateContent(prompt);
            const response = await result.response;
            return response.text();
        } catch (err) {
            return "AI Analysis failed, but student is waiting.";
        }
    }

    async sendMainMenu(userId) {
        await db.updateUser(userId, { state: 'MAIN_MENU' });

        // MSG_01_WELCOME
        await this.sendMessage(userId, "Namaste 🙏\n\nWelcome to Patanjali International Yoga Foundation.\n\nPlease choose an option below:");

        await this.sendList(userId, "Main Menu", "How can we guide your journey today?", "VIEW OPTIONS", [
            { title: "200 HOUR TTC", desc: "FOUNDATION TEACHER TRAINING" },
            { title: "300 HOUR TTC", desc: "ADVANCED TEACHER TRAINING" },
            { title: "YOGA RETREAT", desc: "TRANSFORMATION & RELAXATION" },
            { title: "JUST EXPLORING", desc: "DOWNLOAD BROCHURE & INFO" }
        ]);
    }

    async start200HFlow(userId) {
        await db.updateUser(userId, { course_interest: '200H', state: '200H_INTRO' });
        // MSG_200_01_INTRO
        await this.sendMessage(userId, "Our 200 Hour Yoga Teacher Training is internationally certified and suitable for beginners and dedicated practitioners.\n\nLet me understand you better.");
        await this.handleFlow(userId, "ok", { state: '200H_INTRO' }); // Trigger next step
    }

    async send200HRecommendation(userId) {
        // MSG_200_06_BATCH_OFFER
        await this.sendMessage(userId, "Upcoming Batch:\n\n📅 {Batch_Dates}\n💰 {Course_Fee}\n🛏 {Accommodation_Type}\n🎓 Yoga Alliance Certified\n🪑 Seats Remaining: {Seats_Left}\n\nHow would you like to proceed?");

        await this.sendList(userId, "RECOMMENDATION", "Select an option below:", "SELECT INFO", [
            { title: "COURSE DETAILS", desc: "CURRICULUM & CERTIFICATION" },
            { title: "VISA & TRAVEL", desc: "TRAVEL & VISA GUIDANCE" },
            { title: "DAILY SCHEDULE", desc: "MEDITATION & ASANA TIMES" },
            { title: "PAYMENT OPTIONS", desc: "PRICING & DEPOSIT INFO" },
            { title: "RESERVE MY SEAT", desc: "PAY DEPOSIT NOW" }
        ]);
    }

    async handle200HObjection(userId, input) {
        // MSG_200_11_DEPOSIT_LINK
        if (input === "RESERVE MY SEAT") {
            const link = await this.createPaymentLink(userId, 200, "200H TTC Deposit");
            await this.sendUrlButton(userId, "Please complete your deposit below:\n\nYour seat will be confirmed immediately after payment.", "Pay Deposit Now", link);
            return true;
            // MSG_200_07_COURSE_DETAILS
        } else if (input === "COURSE DETAILS") {
            await this.sendMessage(userId, "Program Includes:\n\n🧘 Asana & Alignment\n🌬 Pranayama\n📖 Philosophy\n🧠 Anatomy\n🎓 Teaching Methodology\n🕉 Meditation\n\nWould you like to reserve your seat?");
            await this.send200HRecommendation(userId);
            return true;
            // MSG_200_08_VISA
        } else if (input === "VISA & TRAVEL") {
            await this.sendMessage(userId, "✈ Nearest Airport: Jolly Grant, Dehradun\n🚕 Pickup available\n🛂 Tourist Visa recommended\n\nMore details shared after reservation.");
            await this.send200HRecommendation(userId);
            return true;
            // MSG_200_09_SCHEDULE
        } else if (input === "DAILY SCHEDULE") {
            await this.sendMessage(userId, "Sample Daily Schedule:\n\n05:30 Practice\n10:00 Theory\n16:00 Teaching Practice\n18:00 Meditation\n\nSundays are rest days.");
            await this.send200HRecommendation(userId);
            return true;
            // MSG_200_10_PAYMENT_INFO
        } else if (input === "PAYMENT OPTIONS") {
            const link = await this.createPaymentLink(userId, 200, "200H TTC Deposit");
            await this.sendUrlButton(userId, "To secure your seat, a refundable deposit of {Deposit_Amount} is required.\n\nBalance can be paid on arrival.\n\nProceed with reservation?", "Pay Deposit Now", link);
            return true;
        }
        return false;
    }

    async start300HFlow(userId) {
        await db.updateUser(userId, { course_interest: '300H', state: '300H_ELIGIBILITY' });
        // MSG_300_01_INTRO + MSG_300_02_ELIGIBILITY
        await this.sendMessage(userId, "Our 300 Hour TTC is an advanced certification for dedicated teachers seeking mastery.\n\nLet us confirm your eligibility.");
        await this.sendButtons(userId, "Have you completed a 200 Hour TTC?", ["Yes", "No"]);
    }

    async send300HRecommendation(userId) {
        // MSG_300_08_BATCH
        await this.sendMessage(userId, "Upcoming 300H Batch:\n\n📅 {Batch_Dates}\n💰 {Course_Fee}\n🪑 Limited Seats: {Seats_Left}\n\nProceed?");

        await this.sendList(userId, "300H RECOMMENDATION", "Select an option below:", "SELECT INFO", [
            { title: "300H DETAILS", desc: "CURRICULUM & FACULTY" },
            { title: "FACULTY INFO", desc: "MEET THE MASTERS" },
            { title: "300H VISA INFO", desc: "ADVANCED VISA GUIDANCE" },
            { title: "300H PAYMENT", desc: "PRICING & DEPOSIT" },
            { title: "300H RESERVE", desc: "SECURE YOUR SPOT" }
        ]);
    }

    async handle300HObjection(userId, input) {
        // MSG_300_14_APPROVAL
        if (input === "300H RESERVE") {
            const link = await this.createPaymentLink(userId, 300, "300H TTC Deposit");
            await this.sendMessage(userId, "Please upload:\n\n📜 200H Certificate\n📘 Passport copy (if international)");
            await this.sendUrlButton(userId, "Your documents are approved.\n\nPlease complete your deposit:", "Pay Deposit Now", link);
            return true;
            // MSG_300_09_CURRICULUM
        } else if (input === "300H DETAILS") {
            await this.sendMessage(userId, "Includes:\n\n🧘 Advanced Alignment\n📖 In-depth Philosophy\n🎓 Teaching Practicum\n🌬 Advanced Pranayama\n🕉 Subtle Body Study");
            await this.send300HRecommendation(userId);
            return true;
            // MSG_300_10_FACULTY
        } else if (input === "FACULTY INFO") {
            await this.sendMessage(userId, "Training guided by experienced teachers rooted in traditional yogic lineage.");
            await this.send300HRecommendation(userId);
            return true;
            // MSG_300_11_VISA
        } else if (input === "300H VISA INFO") {
            await this.sendMessage(userId, "✈ Airport: Dehradun\n🛂 Tourist Visa recommended\n🚕 Pickup available");
            await this.send300HRecommendation(userId);
            return true;
            // MSG_300_12_PAYMENT
        } else if (input === "300H PAYMENT") {
            const link = await this.createPaymentLink(userId, 300, "300H TTC Deposit");
            await this.sendUrlButton(userId, "Deposit required: {Deposit_Amount}\n\nProceed?", "Pay Deposit Now", link);
            return true;
        }
        return false;
    }

    async startRetreatFlow(userId) {
        await db.updateUser(userId, { course_interest: 'Retreat', state: 'RETREAT_DURATION' });
        // MSG_RET_01_INTRO
        await this.sendButtons(userId, "We offer short yoga retreats in Rishikesh.\n\nSelect duration:", ["3–5 Days", "7 Days", "10–14 Days"]);
    }

    async sendRetreatRecommendation(userId) {
        // MSG_RET_06_SUMMARY
        await this.sendMessage(userId, "Retreat Summary:\n\n📅 {Selected_Dates}\n💰 {Total_Fee}\n🛏 {Room_Type}\n\nProceed?");

        await this.sendList(userId, "RETREAT INFO", "Select an option below:", "SELECT INFO", [
            { title: "RETREAT SCHEDULE", desc: "DAILY ACTIVITIES" },
            { title: "WHAT'S INCLUDED", desc: "PACKAGE BENEFITS" },
            { title: "RETREAT TRAVEL", desc: "PICKUP & LOGISTICS" },
            { title: "RETREAT PAYMENT", desc: "BOOKING & PRICING" },
            { title: "BOOK MY RETREAT", desc: "CONFIRM DATES" }

        ]);
    }

    async handleRetreatObjection(userId, input) {
        // MSG_RET_10_CONFIRM
        if (input === "BOOK MY RETREAT") {
            const link = await this.createPaymentLink(userId, 100, "Yoga Retreat Deposit");
            await this.sendUrlButton(userId, "Deposit required: {Deposit_Amount}\n\nProceed?", "Book Retreat Now", link);
            return true;
            // MSG_RET_07_SCHEDULE
        } else if (input === "RETREAT SCHEDULE") {
            await this.sendMessage(userId, "Daily:\n\nMorning Practice\nWorkshops\nFree Time\nEvening Meditation");
            await this.sendRetreatRecommendation(userId);
            return true;
            // MSG_RET_08_INCLUSIONS
        } else if (input === "WHAT'S INCLUDED") {
            await this.sendMessage(userId, "Includes:\n\nAccommodation\nVegetarian Meals\nYoga Sessions\nExcursions");
            await this.sendRetreatRecommendation(userId);
            return true;
        } else if (input === "RETREAT TRAVEL") {
            await this.sendMessage(userId, "✈ Nearest Airport: Jolly Grant, Dehradun\n🚕 Pickup available\n🛂 Tourist Visa recommended");
            await this.sendRetreatRecommendation(userId);
            return true;
            // MSG_RET_09_PAYMENT
        } else if (input === "RETREAT PAYMENT") {
            const link = await this.createPaymentLink(userId, 100, "Yoga Retreat Deposit");
            await this.sendUrlButton(userId, "Deposit required: {Deposit_Amount}\n\nProceed?", "Pay Deposit Now", link);
            return true;
        }
        return false;
    }

    async startExploringFlow(userId) {
        await db.updateUser(userId, { state: 'EXPLORING_INTENT' });
        // MSG_EXP_01_INTENT — 4 options require a list (buttons max 3)
        await this.sendList(userId, "Exploring", "What are you looking for?", "VIEW OPTIONS", [
            { title: "Become a Teacher", desc: "EXPLORE TEACHER TRAINING" },
            { title: "Join a Retreat", desc: "EXPLORE RETREATS" },
            { title: "Deepen Practice", desc: "PERSONAL GROWTH" },
            { title: "Gathering Info", desc: "JUST BROWSING" }
        ]);
    }
}
