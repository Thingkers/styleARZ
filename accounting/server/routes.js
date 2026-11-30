const path = require("path");
const express = require("express");
const expenses = require("./expenses");
const roles = require("./roles");
const { verifyPassword, signToken, verifyToken, publicUser } = require("./auth");
const { loadMainData, loadMainUsers } = require("./mainData");
const { loadAcct, saveAcct } = require("./acctStore");

const UPLOADS_DIR = path.join(__dirname, "..", "uploads");

/** Every request re-reads live data, so nothing here is stale. */
async function loadState() {
  const [main, acct] = await Promise.all([loadMainData(), loadAcct()]);
  return { ...main, ...acct };
}

// Writes run one at a time, so two concurrent saves can never overwrite each other.
let writeChain = Promise.resolve();
function runSerialized(task) {
  const run = writeChain.then(task);
  writeChain = run.catch(() => {});
  return run;
}

/** Load fresh state, apply the change, then save only the accounting collections. */
function mutate(change) {
  return runSerialized(async () => {
    const state = await loadState();
    expenses.ensureExpenseCollections(state);
    const result = await change(state);
    await saveAcct(state);
    return result;
  });
}

function cleanEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function wrap(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
      if (status === 500) console.error("[accounting]", error);
      res.status(status).json({ error: status === 500 ? "Something went wrong." : error.message });
    }
  };
}

async function attachUser(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const payload = verifyToken(token);
    if (!payload) {
      req.user = null;
      return next();
    }
    const users = await loadMainUsers();
    req.user = users.find((user) => user.id === payload.id) || null;
    next();
  } catch (error) {
    next(error);
  }
}

function requireStaff(req, res, next) {
  if (!roles.isStaff(req.user)) return res.status(403).json({ error: "Atelier access only." });
  next();
}

function createRouter() {
  const router = express.Router();
  router.use(attachUser);

  router.post(
    "/auth/login",
    wrap(async (req, res) => {
      const email = cleanEmail(req.body && req.body.email);
      const password = String((req.body && req.body.password) || "");
      const users = await loadMainUsers();
      const user = users.find((entry) => cleanEmail(entry.email) === email);
      if (!user || !verifyPassword(password, user)) {
        return res.status(401).json({ error: "Email or password is incorrect." });
      }
      if (!roles.isStaff(user)) return res.status(403).json({ error: "Atelier access only." });
      res.json({ token: signToken(user), user: publicUser(user) });
    })
  );

  router.get("/auth/me", (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  router.use("/admin", requireStaff);

  // ---- Expense categories ----
  router.get(
    "/admin/expenses/categories",
    wrap(async (req, res) => {
      const state = await loadState();
      expenses.ensureExpenseCollections(state);
      res.json({ categories: expenses.listCategories(state), paymentMethods: expenses.PAYMENT_METHODS });
    })
  );

  router.post(
    "/admin/expenses/categories",
    wrap(async (req, res) => {
      const result = await mutate((state) => expenses.addCategory(state, req.body && req.body.name));
      res.status(result.created ? 201 : 200).json(result);
    })
  );

  router.delete(
    "/admin/expenses/categories",
    wrap(async (req, res) => {
      const result = await mutate((state) => expenses.deleteCategory(state, req.body && req.body.name));
      res.json(result);
    })
  );

  // ---- Operating expenses ----
  router.get(
    "/admin/expenses",
    wrap(async (req, res) => {
      const state = await loadState();
      expenses.ensureExpenseCollections(state);
      res.json({
        ...expenses.listExpenses(state, req.query || {}),
        categories: expenses.listCategories(state),
        paymentMethods: expenses.PAYMENT_METHODS,
      });
    })
  );

  router.post(
    "/admin/expenses",
    wrap(async (req, res) => {
      const expense = await mutate((state) => expenses.createExpense(state, req.body || {}, req.user, UPLOADS_DIR));
      res.status(201).json({ expense, categories: expenses.listCategories(await loadState()) });
    })
  );

  router.patch(
    "/admin/expenses/:id",
    wrap(async (req, res) => {
      const expense = await mutate((state) =>
        expenses.updateExpense(state, req.params.id, req.body || {}, req.user, UPLOADS_DIR)
      );
      res.json({ expense, categories: expenses.listCategories(await loadState()) });
    })
  );

  router.delete(
    "/admin/expenses/:id",
    wrap(async (req, res) => {
      const removed = await mutate((state) => expenses.deleteExpense(state, req.params.id, UPLOADS_DIR));
      res.json({ removed, categories: expenses.listCategories(await loadState()) });
    })
  );

  // ---- Profit & loss, accounts, transfers, other income, ledger ----
  router.get(
    "/admin/finance/pnl",
    wrap(async (req, res) => {
      const state = await loadState();
      expenses.ensureExpenseCollections(state);
      res.json(expenses.buildProfitLossReport(state, req.query || {}));
    })
  );

  router.get(
    "/admin/finance/accounts",
    wrap(async (req, res) => {
      const state = await loadState();
      expenses.ensureExpenseCollections(state);
      res.json({
        ...expenses.listAccountsWithBalances(state),
        transfers: expenses.listTransfers(state, req.query || {}),
      });
    })
  );

  router.post(
    "/admin/finance/accounts",
    wrap(async (req, res) => {
      const result = await mutate((state) => {
        const account = expenses.createAccount(state, req.body || {});
        return { account, ...expenses.listAccountsWithBalances(state) };
      });
      res.status(201).json(result);
    })
  );

  router.patch(
    "/admin/finance/accounts/:id",
    wrap(async (req, res) => {
      const result = await mutate((state) => {
        const account = expenses.updateAccount(state, req.params.id, req.body || {});
        return { account, ...expenses.listAccountsWithBalances(state) };
      });
      res.json(result);
    })
  );

  router.delete(
    "/admin/finance/accounts/:id",
    wrap(async (req, res) => {
      const result = await mutate((state) => {
        const removed = expenses.deleteAccount(state, req.params.id);
        return { removed, ...expenses.listAccountsWithBalances(state) };
      });
      res.json(result);
    })
  );

  router.post(
    "/admin/finance/transfers",
    wrap(async (req, res) => {
      const result = await mutate((state) => {
        const transfer = expenses.createTransfer(state, req.body || {}, req.user);
        return { transfer, ...expenses.listAccountsWithBalances(state) };
      });
      res.status(201).json(result);
    })
  );

  router.delete(
    "/admin/finance/transfers/:id",
    wrap(async (req, res) => {
      const result = await mutate((state) => {
        const removed = expenses.deleteTransfer(state, req.params.id);
        return { removed, ...expenses.listAccountsWithBalances(state) };
      });
      res.json(result);
    })
  );

  router.get(
    "/admin/finance/incomes",
    wrap(async (req, res) => {
      const state = await loadState();
      expenses.ensureExpenseCollections(state);
      res.json(expenses.listOtherIncomes(state, req.query || {}));
    })
  );

  router.post(
    "/admin/finance/incomes",
    wrap(async (req, res) => {
      const income = await mutate((state) => expenses.createOtherIncome(state, req.body || {}, req.user));
      res.status(201).json({ income });
    })
  );

  router.patch(
    "/admin/finance/incomes/:id",
    wrap(async (req, res) => {
      const income = await mutate((state) =>
        expenses.updateOtherIncome(state, req.params.id, req.body || {}, req.user)
      );
      res.json({ income });
    })
  );

  router.delete(
    "/admin/finance/incomes/:id",
    wrap(async (req, res) => {
      const removed = await mutate((state) => expenses.deleteOtherIncome(state, req.params.id));
      res.json({ removed });
    })
  );

  router.get(
    "/admin/finance/ledger",
    wrap(async (req, res) => {
      const state = await loadState();
      expenses.ensureExpenseCollections(state);
      res.json(expenses.buildLedger(state, req.query || {}));
    })
  );

  router.use((req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  return router;
}

module.exports = { createRouter, UPLOADS_DIR };
