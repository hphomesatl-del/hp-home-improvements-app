const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

module.exports = (pool) => {
  const router = express.Router();

  const CUSTOMER_PASSWORD = 'hphomes';
  const JWT_SECRET = process.env.JWT_SECRET || 'hp-secret-key-change-in-production';

  const normalizeLogin = (value = '') => 
    String(value).trim().toLowerCase().replace(/[^a-z0-9]/g, '');

  const adminLogins = {
    'greg': { password: 'admin2421', name: 'Greg Hutzell', role: 'admin' },
    'zachary': { password: 'admin2421', name: 'Zachary Hutzell', role: 'admin' },
    'drake': { password: 'admin2421', name: 'Drake Hutzell', role: 'admin' },
    'tyler': { password: 'admin2421', name: 'Tyler Hutzell', role: 'admin' }
  };

  const emailAdminMap = { 'hphomesatl': 'greg' };

  // DEBUG endpoint to test login logic
  router.post('/debug-login', async (req, res) => {
    try {
      const { email, username, password } = req.body;
      const loginField = username || email;

      const lookupKey = normalizeLogin(
        String(loginField).includes('@') 
          ? String(loginField).split('@')[0] 
          : loginField
      );
      
      const resolvedKey = emailAdminMap[lookupKey] || lookupKey;
      const adminUser = adminLogins[resolvedKey];

      res.json({
        received: { username, email, password },
        lookupKey,
        resolvedKey,
        adminUser: adminUser ? { name: adminUser.name, hasPassword: !!adminUser.password } : null,
        passwordMatch: adminUser?.password === password,
        adminKeys: Object.keys(adminLogins),
        resolvedKeyExists: resolvedKey in adminLogins
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/login', async (req, res) => {
    try {
      const { email, username, password } = req.body;
      const loginField = username || email;

      if (!loginField || !password) {
        return res.status(400).json({ error: 'Missing credentials' });
      }

      const lookupKey = normalizeLogin(
        String(loginField).includes('@') 
          ? String(loginField).split('@')[0] 
          : loginField
      );
      
      const resolvedKey = emailAdminMap[lookupKey] || lookupKey;
      const adminUser = adminLogins[resolvedKey];

      let validUser = null;

      if (adminUser) {
        if (adminUser.password !== password) {
          return res.status(401).json({ error: 'Invalid credentials' });
        }

        validUser = {
          id: uuidv4(),
          email: `${normalizeLogin(loginField)}@hphomeimprovements.com`,
          name: adminUser.name,
          role: adminUser.role,
          projectIds: []
        };
      } else {
        if (normalizeLogin(password) !== CUSTOMER_PASSWORD) {
          return res.status(401).json({ error: 'Invalid credentials' });
        }

        const result = await pool.query(
          'SELECT id, first_name, last_name, email FROM customers WHERE last_name ILIKE $1 LIMIT 1',
          [loginField]
        );

        if (result.rows.length === 0) {
          return res.status(401).json({ error: 'Invalid credentials' });
        }

        const customer = result.rows[0];
        validUser = {
          id: customer.id,
          email: customer.email,
          name: `${customer.first_name} ${customer.last_name}`,
          role: 'customer',
          projectIds: []
        };
      }

      const token = jwt.sign(
        { userId: validUser.id, email: validUser.email, role: validUser.role },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.json({
        token,
        user: {
          id: validUser.id,
          email: validUser.email,
          name: validUser.name,
          role: validUser.role
        }
      });

    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/logout', (req, res) => {
    res.json({ success: true });
  });

  return router;
};
