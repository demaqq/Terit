import express, { Request, Response } from 'express';
import { ThinkingLevel } from '@google/genai';
import { ai } from './gemini.js';
import { buildCopilotSystemPrompt, getNicheGuidance } from './prompts.js';
import { limitAiRequests, requireVerifiedFirebaseUser } from './auth.js';

export const apiRouter = express.Router();

const businessTypes = new Set(['shop', 'store', 'minimarket', 'supermarket', 'pharmacy', 'building', 'other']);
const languages = new Set(['en', 'am', 'om', 'ti', 'so']);
const safeBusinessType = (value: unknown) =>
  typeof value === 'string' && businessTypes.has(value) ? value : 'shop';
const safeLanguage = (value: unknown) =>
  typeof value === 'string' && languages.has(value) ? value : 'en';

apiRouter.use('/gemini', requireVerifiedFirebaseUser, limitAiRequests);

// Multi-turn chat endpoint
apiRouter.post('/gemini/chat', async (req: Request, res: Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'A valid JSON request body is required.' });
    }
    const { messages, modelMode, inventoryContext, language, businessType, businessRules, ownerNotes } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Messages array is required.' });
    }
    if (
      messages.length > 20 ||
      messages.some((m: unknown) => {
        if (!m || typeof m !== 'object') return true;
        const message = m as { role?: unknown; content?: unknown };
        return !['user', 'assistant', 'model'].includes(String(message.role)) ||
          typeof message.content !== 'string' || message.content.length === 0 || message.content.length > 8000;
      }) ||
      JSON.stringify(messages).length > 40_000 ||
      (inventoryContext !== undefined && JSON.stringify(inventoryContext).length > 40_000) ||
      (businessRules !== undefined &&
        (!businessRules || typeof businessRules !== 'object' || Array.isArray(businessRules) || JSON.stringify(businessRules).length > 8_000)) ||
      (ownerNotes !== undefined && (typeof ownerNotes !== 'string' || ownerNotes.length > 4_000))
    ) {
      return res.status(400).json({ error: 'Conversation too long or malformed.' });
    }

    const modelName = modelMode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
    const systemInstruction = buildCopilotSystemPrompt({
      language: safeLanguage(language),
      businessType: safeBusinessType(businessType),
      inventoryContext,
      businessRules,
      ownerNotes: typeof ownerNotes === 'string' ? ownerNotes : undefined,
    });

    const contents = messages.map((m: { role: string; content: string }) => ({
      role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const config: Record<string, unknown> = { systemInstruction };
    if (modelName === 'gemini-4-hydrogen') {
      if (modelMode === 'complex') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
      } else {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
    }

    const response = await ai.models.generateContent({
      model: modelName,
      contents,
      config,
    });
    const reply = response.text || 'I could not generate a response. Please try again.';
    res.json({ reply, modelUsed: modelName });
  } catch (error: unknown) {
    console.error('Error in /api/gemini/chat:', error);
    res.status(500).json({
      // Don't forward raw upstream errors (they can expose project/key/config details).
      error: 'Failed to generate chat response',
    });
  }
});

// Smart Audit & Restock Recommender
apiRouter.post('/gemini/audit-stock', async (req: Request, res: Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'A valid JSON request body is required.' });
    }
    const { items, suppliers, businessType, language } = req.body;
    if (!Array.isArray(items) || items.length > 500 || !Array.isArray(suppliers) || suppliers.length > 200) {
      return res.status(400).json({ error: 'Inventory items and suppliers must be valid lists.' });
    }
    const sector = safeBusinessType(businessType);
    const responseLanguage = safeLanguage(language);
    const nicheGuidance = getNicheGuidance(sector);

    const prompt = `Perform a sector-specific operational & procurement stock audit for this ${sector.toUpperCase()} workspace. Respond in language code "${responseLanguage}" and report all currency values in Ethiopian Birr (ETB).

Sector Priorities:
${nicheGuidance}

Inventory items: ${JSON.stringify(items || [])}
Suppliers: ${JSON.stringify(suppliers || [])}

Identify:
1. Urgent Stockout & Expiry/Spoilage Risks (items where quantity <= minStockAlert, or near-expiry batches).
2. Overstocked Items / Dead Capital tied up in ETB.
3. Recommended Purchase Orders (with suggested reorder quantities and supplier pairings).
4. Total Estimated Reorder Budget in ETB and top 3 immediate action steps.
Format cleanly with numbered sections and concise bullets.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction: `You are an elite Ethiopian supply chain auditor specializing in ${sector.toUpperCase()} operations. All costs and valuations must be stated in ETB.`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    });

    res.json({ auditReport: response.text || 'Audit completed without remarks.' });
  } catch (error: unknown) {
    console.error('Error in /api/gemini/audit-stock:', error);
    res.status(500).json({
      error: 'Failed to audit stock',
    });
  }
});

