require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const passport = require('passport');
const { corsOptions } = require('./middleware/cors');

require('./config/passport');
const { connectDatabase } = require('./config/database');
const prisma = require('./config/prisma');
const { getClientBaseUrl, getGoogleCallbackUrl } = require('./config/appUrls');

const authRoutes = require('./routes/auth');
const expenseRoutes = require('./routes/expenses');
const budgetRoutes = require('./routes/budget');
const aiRoutes = require('./routes/ai');
const splitsRoutes = require('./routes/splits');
const friendsRoutes = require('./routes/friends');
const requestsRoutes = require('./routes/requests');
const allowanceRequestRoutes = require('./routes/allowance-requests');
const recurringRoutes = require('./routes/recurring');
const notificationRoutes = require('./routes/notifications');
const gamificationRoutes = require('./routes/gamification');
const chatSessionRoutes = require('./routes/chatSessions');
const survivalRoutes = require('./routes/survival');
const statsRoutes = require('./routes/stats');
const userRoutes = require('./routes/user');
const analyticsRoutes = require('./routes/analytics');
const jarsRoutes = require('./routes/jars');
const wishlistRoutes = require('./routes/wishlist');
const categoryRoutes = require('./routes/categories');
const budgetsRoutes = require('./routes/budgets');
const goalsRoutes = require('./routes/goals');
const { runAutoContribute } = require('./routes/jars');
const { runCheckPrices } = require('./routes/wishlist');

const app = express();

app.use(cors(corsOptions));
app.use(express.json());
app.use(passport.initialize());

// Health check — available as soon as HTTP listens, before any DB finishes connecting.
// `dbReady` reflects **PostgreSQL** (the v2 source of truth for auth and transactions),
// because the web client gates login on this flag. Mongo is legacy-only and is reported
// separately so an absent or dead Mongo can never block login again.
app.get('/api/health', async (req, res) => {
  let dbReady = false;
  let dbError;
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    dbReady = true;
  } catch (err) {
    dbError = err.message;
  }

  res.json({
    status: 'ok',
    dbReady,
    db: 'postgres',
    // Which build is actually serving. Without this there is no way to tell a
    // deployed fix from an undeployed one from outside: the phone parsed a Canara
    // "Dr." debit that this server then rejected as unparsable, and the only
    // difference between them was a commit nobody could see. Render injects
    // RENDER_GIT_COMMIT automatically.
    commit: (process.env.RENDER_GIT_COMMIT || 'unknown').slice(0, 7),
    ...(dbError && process.env.NODE_ENV !== 'production' ? { dbError } : {}),
    legacyMongoReady: mongoose.connection.readyState === 1,
    timestamp: new Date(),
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/budget', budgetRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/splits', splitsRoutes);
app.use('/api/friends', friendsRoutes);
app.use('/api/requests', requestsRoutes);
app.use('/api/allowance', allowanceRequestRoutes);
app.use('/api/allowance-requests', allowanceRequestRoutes); // legacy path
app.use('/api/recurring', recurringRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/gamification', gamificationRoutes);
app.use('/api/chat', chatSessionRoutes);
app.use('/api/survival', survivalRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/user', userRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/jars', jarsRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/budgets', budgetsRoutes);
app.use('/api/goals', goalsRoutes);
app.use('/api/ingest', require('./routes/ingest'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/export', require('./routes/export'));
app.use('/api/digest', require('./routes/digest'));
app.use('/api/share', require('./routes/share'));
// The only route mounted without verifyJWT. See routes/publicReport.js — it holds one
// route on purpose, so nothing is ever made public by being added to the wrong file.
app.use('/api/public', require('./routes/publicReport'));
// v2 RAG assistant. routes/ai.js above is the v1 Mongoose-backed one; they share no code.
app.use('/api/assistant', require('./routes/assistant'));

// Unknown /api routes answer in JSON rather than Express's default HTML 404.
// See middleware/apiNotFound.js for why this matters. Must stay below every /api mount.
app.use('/api', require('./middleware/apiNotFound'));

const cron = require('node-cron');

// The weekly digest — Monday 09:00, server time.
//
// A nudge that does not need the user to open the app, which is the gap every other
// screen leaves: a student who has stopped checking is the one who most needs to, and
// no dashboard reaches them.
//
// Cron rather than a request-time check because the whole point is that it fires when
// nobody is looking. runWeeklyDigest never throws — one user's bad data must not cost
// everyone else their digest — and it writes an in-app notification regardless of
// whether email is configured, so the feature degrades to quiet rather than to broken.
cron.schedule('0 9 * * 1', async () => {
  try {
    await require('./services/digestDelivery').runWeeklyDigest();
  } catch (error) {
    console.error('Weekly digest cron failed:', error);
  }
});
const RecurringExpense = require('./models/RecurringExpense');
const Expense = require('./models/Expense');

// Run daily at 9:00 AM
cron.schedule('0 9 * * *', async () => {
  console.log('Running recurring expenses cron job...');
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Find due active recurring expenses
    const dueExpenses = await RecurringExpense.find({
      isActive: true,
      nextDate: { $lte: today }
    });

    for (const recurring of dueExpenses) {
      // 1. Create the expense
      const expense = new Expense({
        userId: recurring.userId,
        amount: recurring.amount,
        category: recurring.category,
        description: recurring.description + ' (Auto-Recurring)',
        date: new Date()
      });
      await expense.save();

      // 2. Update the nextDate for the recurring expense
      const nextDate = new Date(recurring.nextDate);
      if (recurring.frequency === 'weekly') {
        nextDate.setDate(nextDate.getDate() + 7);
      } else if (recurring.frequency === 'monthly') {
        nextDate.setMonth(nextDate.getMonth() + 1);
      }
      
      recurring.nextDate = nextDate;
      await recurring.save();
      console.log(`Processed recurring expense: ${recurring.description}`);
    }
  } catch (error) {
    console.error('Failed to process recurring expenses:', error);
  }
});

const { Expo } = require('expo-server-sdk');
const expo = new Expo();
const User = require('./models/User');

// Weekly Summary - Every Sunday at 9:00 AM
cron.schedule('0 9 * * 0', async () => {
  console.log('Running weekly summary push notification cron job...');
  try {
    const users = await User.find({ expoPushToken: { $exists: true, $ne: null } });
    
    for (const user of users) {
      // Calculate stats for the last 7 days
      const lastWeek = new Date();
      lastWeek.setDate(lastWeek.getDate() - 7);
      
      const expenses = await Expense.find({
        userId: user._id,
        date: { $gte: lastWeek }
      });

      const totalSpent = expenses.reduce((acc, curr) => acc + curr.amount, 0);
      const avgDaily = (totalSpent / 7).toFixed(0);
      
      // Simplified "On track" logic: compare with allowance / 4 (roughly)
      const weeklyBudget = user.allowance / 4;
      const status = totalSpent <= weeklyBudget ? 'On track✅' : 'Over⚠️';

      const messageBody = `📊 Week: Spent ₹${new Intl.NumberFormat('en-IN').format(totalSpent)} | Avg ₹${new Intl.NumberFormat('en-IN').format(avgDaily)}/day | ${status}`;

      if (!Expo.isExpoPushToken(user.expoPushToken)) {
        console.error(`Push token ${user.expoPushToken} is not a valid Expo push token`);
        continue;
      }

      const messages = [{
        to: user.expoPushToken,
        sound: 'default',
        title: 'Weekly Spending Summary',
        body: messageBody,
        data: { screen: 'report' },
      }];

      let chunks = expo.chunkPushNotifications(messages);
      for (let chunk of chunks) {
        try {
          await expo.sendPushNotificationsAsync(chunk);
        } catch (error) {
          console.error('Error sending push notification chunk:', error);
        }
      }
    }
  } catch (error) {
    console.error('Failed to send weekly summaries:', error);
  }
});

cron.schedule('0 21 * * *', async () => {
  try {
    await runAutoContribute();
  } catch (error) {
    console.error('Jar auto-contribute cron failed:', error);
  }
});

cron.schedule('0 */6 * * *', async () => {
  try {
    await runCheckPrices();
  } catch (error) {
    console.error('Wishlist price check cron failed:', error);
  }
});

const PORT = process.env.PORT || 5000;

// Listen immediately so a Render cold start stops showing the loading page.
// PostgreSQL (Prisma) is the v2 source of truth and connects lazily per query.
// Mongo is legacy v1 only: it is OPTIONAL and must never block boot or login.
const httpServer = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`CLIENT_URL redirect base: ${getClientBaseUrl()}`);
  console.log(`Google callback: ${getGoogleCallbackUrl()}`);

  if (!process.env.DATABASE_URL) {
    console.error(
      'FATAL CONFIG: DATABASE_URL is not set. Auth, budgets and ingestion will all fail. ' +
        'Set it to the PostgreSQL connection string (see server/.env.example).'
    );
  }

  // Warm the Postgres pool so the first login is not paying connect latency.
  prisma
    .$queryRawUnsafe('SELECT 1')
    .then(() => console.log('PostgreSQL ready (Prisma)'))
    .catch((err) => console.error('PostgreSQL not reachable:', err.message));

  // Legacy v1 Mongo routes only. Skipped entirely when MONGO_URI is absent.
  if (!process.env.MONGO_URI) {
    console.warn('MONGO_URI not set — skipping legacy MongoDB connection (v1 routes disabled).');
    return;
  }

  connectDatabase()
    .then(() => console.log('Legacy MongoDB connected'))
    .catch((err) => {
      console.error('Legacy MongoDB connection error (non-fatal):', err.message);
      setTimeout(() => {
        connectDatabase().catch((retryErr) => {
          console.error('Legacy MongoDB retry failed (non-fatal):', retryErr.message);
        });
      }, 5000);
    });
});

// Websocket push on /ws. Attached after listen so a failure here can never stop the
// HTTP API from serving — real-time is an enhancement, not a requirement.
try {
  require('./services/realtime').attach(httpServer);
  console.log('Websocket server attached on /ws');
} catch (err) {
  console.error('Websocket attach failed (non-fatal):', err.message);
}
