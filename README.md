# 🧘‍♂️ YogaLead MasterFlow | WhatsApp Enrollment Automation

A premium, intelligent WhatsApp bot and admin dashboard designed for Yoga Schools.

## 🚀 Key Features
- **Intelligent Qualification**: Automatically qualifies leads for 200H TTC, 300H TTC, or Retreats.
- **Dynamic Flows**: Guided conversation styles based on experience level and interest.
- **Objection Handling**: Built-in menus to handle common questions about visas, schedules, and pricing.
- **Premium Admin Dashboard**: Real-time monitoring of leads, status tracking, and manual intervention.
- **State Persistence**: Uses SQLite to remember student progress and preferences.

## 🛠 Tech Stack
- **Backend**: Node.js, Express.js
- **Bot**: `whatsapp-web.js` (using Puppeteer)
- **Database**: SQLite3
- **Frontend**: Vanilla HTML/CSS/JS with Socket.io for real-time updates.

## 🏃‍♂️ Getting Started

### 1. Installation
```bash
npm install
```

### 2. Run the Server
```bash
npm run dev
```

### 3. Connect WhatsApp
- Open `http://localhost:3000` in your browser.
- Scan the QR code with your WhatsApp (Linked Devices).
- The bot will start responding to messages automatically based on the Master Flow!

## 🌿 Master Flow Structure
1. **START**: Welcome message + Main Menu.
2. **200H TTC**: Qualification -> Experience -> Timeline -> Country -> Accommodation -> Recommendation -> Objection Menu.
3. **300H TTC**: Eligibility check -> Experience -> Timeline -> Objection Menu.
4. **Retreat**: Duration -> Group type -> Package Summary.
5. **Exploring**: Intent-based redirection and brochure delivery.

## ⚙️ Handling Handover
If a student asks for an "advisor", the bot enters **Handover Mode**, disabling auto-replies for that user so an admin can take over from the dashboard or WhatsApp phone.
