import React, { useState, useRef, useEffect, useCallback } from 'react';
import { buildCopilotSystemPrompt } from '../../server/prompts';
import { getClaudeSample } from '../lib/claudeBridge';
import {
  X,
  Send,
  BotMessageSquare,
  Sparkles,
  Zap,
  Brain,
  RotateCcw,
  User,
  Loader2,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  GraduationCap,
  } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { ChatMessage } from '../types/inventory';
import { loadCreditRecords, isOverdue } from '../lib/creditRecords';
import { MAX_CONTEXT_CHARS, trimHistory } from '../lib/chatHistory';
import { ledgerDirection } from '../lib/ledger';

interface AICopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

// Helper to cleanly format inline text and strip ugly asterisks
const formatInlineText = (text: string) => {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      const inner = part.slice(2, -2).replace(/\*/g, '');
      return (
        <strong key={i} className="font-bold text-slate-950 dark:text-white">
          {inner}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-amber-800 dark:text-amber-300 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    // Clean out stray single/double/triple asterisks
    const cleaned = part.replace(/\*{1,3}/g, '');
    return <React.Fragment key={i}>{cleaned}</React.Fragment>;
  });
};

const renderFormattedContent = (content: string, isUserMessage: boolean) => {
  if (isUserMessage) {
    return <div className="whitespace-pre-line">{content}</div>;
  }

  const lines = content.split('\n');
  return (
    <div className="space-y-1.5 text-xs leading-relaxed">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }

        // Headers like ### Header or ## Header
        if (/^#{1,4}\s+/.test(trimmed)) {
          const text = trimmed.replace(/^#{1,4}\s+/, '');
          return (
            <div key={idx} className="font-bold text-amber-700 dark:text-amber-400 text-xs pt-1 uppercase tracking-wider">
              {formatInlineText(text)}
            </div>
          );
        }

        // Bullet lists starting with * or - or • or Ethiopic dash
        if (/^(\*|-|•|⁃|–|—)\s+/.test(trimmed)) {
          const text = trimmed.replace(/^(\*|-|•|⁃|–|—)\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-1">
              <span className="text-amber-500 font-bold shrink-0 mt-0.5">•</span>
              <span className="flex-1">{formatInlineText(text)}</span>
            </div>
          );
        }

        // Numbered lists: 1. or 2. or Ethiopic ፩. ፪. ፫.
        const numMatch = trimmed.match(/^([0-9]+|[፩-፲]+)[.)፦]\s+(.*)/);
        if (numMatch) {
          const [, num, text] = numMatch;
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-1">
              <span className="font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/10 px-1 py-0.2 rounded shrink-0 mt-0.5">
                {num}
              </span>
              <span className="flex-1">{formatInlineText(text)}</span>
            </div>
          );
        }

        return <div key={idx}>{formatInlineText(trimmed)}</div>;
      })}
    </div>
  );
};

export const AICopilotDrawer: React.FC<AICopilotDrawerProps> = ({ isOpen, onClose }) => {
  const {
    items, suppliers, purchaseOrders, warehouses, transactions, businessType, language, t,
    profile, tier, companyProfile, setCompanyProfile, getReorderRecommendations, user,
  } = useInventory();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [modelMode, setModelMode] = useState<'general' | 'fast' | 'complex'>('general');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Size of the floating copilot window on tablets and desktops (phones get a bottom sheet).
  // Three presets via the size button, or drag the top-left corner; the choice is remembered.
  const SIZES = [
    { w: 360, h: 520 },
    { w: 440, h: 640 },
    { w: 680, h: 9999 },
  ];
  const fit = (sz: { w: number; h: number }) => ({
    w: Math.round(Math.min(Math.max(sz.w, 320), window.innerWidth - 32)),
    h: Math.round(Math.min(Math.max(sz.h, 380), window.innerHeight - 32)),
  });
  const [size, setSize] = useState<{ w: number; h: number }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('terit_copilot_size') || 'null');
      if (saved && saved.w > 0 && saved.h > 0) return saved;
    } catch {
      /* ignore */
    }
    return SIZES[0];
  });
  useEffect(() => {
    try {
      localStorage.setItem('terit_copilot_size', JSON.stringify(size));
    } catch {
      /* storage unavailable: keep the size for this visit only */
    }
  }, [size]);
  const shown = typeof window === 'undefined' ? size : fit(size);
  const isWide = shown.w >= SIZES[2].w - 20;
  const cycleSize = () =>
    setSize((cur) => {
      const now = fit(cur);
      const next = SIZES.find((p) => fit(p).w > now.w + 20 || (fit(p).w >= now.w - 20 && fit(p).h > now.h + 20));
      return next || SIZES[0];
    });
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    // The window is anchored bottom-right, so dragging the top-left corner up/left grows it.
    const move = (ev: PointerEvent) => setSize(fit({ w: window.innerWidth - 16 - ev.clientX, h: window.innerHeight - 16 - ev.clientY }));
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.body.style.userSelect = '';
    };
    document.body.style.userSelect = 'none';
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  // Clicking anywhere else in the app closes the copilot (the conversation is kept).
  // Clicks inside a modal opened on top, or on a button that opens the copilot, don't count.
  const close = useCallback(() => onClose(), [onClose]);
  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || panelRef.current?.contains(target)) return;
      if (target.closest('[data-copilot-toggle], [data-backdrop], [data-toast]')) return;
      close();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [isOpen, close]);
  useEffect(() => {
    if (panelRef.current) (panelRef.current as HTMLDivElement & { __teritDismiss?: () => void }).__teritDismiss = close;
  });

  // "Teach Copilot": the owner's own facts and preferences, saved with the company profile.
  const [isTeachOpen, setIsTeachOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState(companyProfile.copilotNotes || '');
  const [notesSaved, setNotesSaved] = useState(false);
  useEffect(() => setNotesDraft(companyProfile.copilotNotes || ''), [companyProfile.copilotNotes]);
  const saveNotes = () => {
    setCompanyProfile({ copilotNotes: notesDraft.trim().slice(0, 2000) });
    setNotesSaved(true);
    setTimeout(() => setNotesSaved(false), 2000);
  };

  const nicheBadgeMap: Record<string, string> = {
    pharmacy: t('biz_pharmacy_title'),
    building: t('biz_building_title'),
    supermarket: t('biz_supermarket_title'),
    minimarket: t('biz_minimarket_title'),
    shop: t('biz_shop_title'),
    store: t('biz_store_title'),
    other: t('biz_other_title'),
  };
  const activeNicheLabel = nicheBadgeMap[businessType] || businessType.toUpperCase();

  // Dynamic welcome message matching active language and niche
  const getWelcomeMessage = () => {
    const totalValuationETB = Math.round(items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0)).toLocaleString();
    switch (language) {
      case 'am':
        return `ሰላም! እኔ **ጥሪት ረዳት** ነኝ — ለ**${activeNicheLabel}** ሥራ የተዘጋጀው የእርስዎ የክምችትና የአቅርቦት ሰንሰለት AI ረዳት።

በአሁኑ ወቅት **${items.length} ዓይነት ዕቃዎች** (ጠቅላላ ዋጋ **${totalValuationETB} ብር**)፣ **${suppliers.length} አቅራቢዎች** እና **${purchaseOrders.length} የግዢ ትዕዛዞችን** እየተከታተልኩ ነው።

በአማርኛ፣ በAfaan Oromoo፣ በትግርኛ፣ በAf Soomaali ወይም በEnglish መጠየቅ ይችላሉ። ዛሬ የንግድ ሥራዎን በምን ልርዳዎት?`;
      case 'om':
        return `Akkam! Ani **Gargaaraa Terit**, gargaaraa AI kan kuusaa fi daldala **${activeNicheLabel}** keessaniiti.

Yeroo ammaa kana **meeshaalee ${items.length}** (gatii **Birrii ${totalValuationETB}**), **dhiyeessitoota ${suppliers.length}** fi **ajajoota bittaa ${purchaseOrders.length}** to'achaan jira.

Afaan Oromoo, አማርኛ, ትግርኛ, Af Soomaali ykn English dhaan na dubbisuu dandeessu. Har'a daldala keessan maal isin gargaaruu danda'a?`;
      case 'ti':
        return `ሰላም! ኣነ **ሓጋዚ ጥሪት** እየ — ን**${activeNicheLabel}** ዝተዳለወ ናይ ክምችትን ዕድጊትን ናይ AI ሓጋዚኹም።

ኣብዚ ሕጂ እዋን **${items.length} ዓይነታት ዕቃ** (ጠቕላላ ዋጋ **${totalValuationETB} ብር**)፣ **${suppliers.length} ኣቕረብትን** **${purchaseOrders.length} ትእዛዛት ዕድጊትን** እከታተል ኣለኹ።

ብትግርኛ፣ ብኣምሓርኛ፣ ብAfaan Oromoo፣ ብAf Soomaali ወይ ብEnglish ክትዛረቡኒ ትኽእሉ ኢኹም። ሎሚ ንግድኹም ብምንታይ ክሕግዘኩም?`;
      case 'so':
        return `Ku soo dhawoow! Waxaan ahay **Kaaliyaha Terit**, kaaliyahaaga AI ee maareynta kaydka iyo howlaha **${activeNicheLabel}**.

Hadda waxaan la socdaa **${items.length} nooc oo alaab ah** (qiimaha guud **${totalValuationETB} Birr**), **${suppliers.length} qeybiye** iyo **${purchaseOrders.length} dalab oo iib ah**.

Waxaad igula hadli kartaa Af Soomaali, English, አማርኛ, Afaan Oromoo, ama ትግርኛ. Sideen maanta ganacsigaaga kuu caawin karaa?`;
      default:
        return `Hello! I am **Terit Copilot**, your sector-trained AI inventory & operations specialist for **${activeNicheLabel}**.

I am currently tracking **${items.length} live SKUs** (**${totalValuationETB} ETB** retail value), **${suppliers.length} suppliers**, and **${purchaseOrders.length} purchase orders**.

Ask me in **English**, **አማርኛ**, **Afaan Oromoo**, **ትግርኛ**, or **Af Soomaali** about pricing margins in ETB, restock points, batch safety, or supplier POs.`;
    }
  };

  // Initialize / refresh welcome message cleanly when business model or language switches on a fresh thread
  useEffect(() => {
    if (messages.length === 0 || (messages.length === 1 && messages[0].id.startsWith('welcome'))) {
      setMessages([
        {
          id: 'welcome',
          role: 'model',
          content: getWelcomeMessage(),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    }
  }, [businessType, items.length, suppliers.length, purchaseOrders.length, language]);

  // Auto-scroll to bottom of thread
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  // Live snapshot of the business sent with each question. Built when a question is sent
  // (not on every render) so a closed copilot costs nothing.
  const buildContext = (maxItems = 150) => {
    const nowMs = Date.now();
    const DAY = 86_400_000;
    const sold30 = new Map<string, number>();
    const lastSaleAt = new Map<string, number>();
    for (const tx of transactions) {
      const at = new Date(tx.createdAt || 0).getTime();
      const isSale = ledgerDirection(tx) === 'out' && (tx.type === 'sale' || tx.type === 'outbound' || tx.referenceType === 'sale');
      if (!isSale) continue;
      if (nowMs - at <= 30 * DAY) sold30.set(tx.itemId, (sold30.get(tx.itemId) || 0) + Math.abs(tx.quantity));
      lastSaleAt.set(tx.itemId, Math.max(lastSaleAt.get(tx.itemId) || 0, at));
    }
    const credit = loadCreditRecords(businessType).filter((r) => r.remainingAmount > 0);
    const overdue = credit.filter((r) => isOverdue(r));
    const reorder = getReorderRecommendations().slice(0, 12);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      currency: 'ETB',
      today: new Date().toISOString().slice(0, 10),
      business: {
        type: businessType,
        name: companyProfile.companyName || undefined,
        city: companyProfile.city || undefined,
        plan: tier,
      },
      totals: {
        items: items.length,
        units: r2(items.reduce((s, i) => s + i.quantity, 0)),
        stockValueAtCostETB: Math.round(items.reduce((s, i) => s + i.quantity * i.costPrice, 0)),
        stockValueAtRetailETB: Math.round(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0)),
        lowStock: items.filter((i) => i.status === 'low_stock').length,
        outOfStock: items.filter((i) => i.status === 'out_of_stock').length,
        openPurchaseOrders: purchaseOrders.filter((p) => p.status === 'ordered').length,
      },
      branches: warehouses.map((w) => w.name),
      // Every item (up to 150), compact: name, sku, category, unit, qty, min, cost, price, sold in 30 days, days since last sale, expiry.
      itemColumns: ['name', 'sku', 'category', 'unit', 'qty', 'min', 'costETB', 'priceETB', 'sold30d', 'daysSinceSale', 'expiry', 'supplier'],
      items: items.slice(0, maxItems).map((i) => {
        const last = lastSaleAt.get(i.id);
        return [
          i.name, i.sku, i.category, i.unitOfMeasure, r2(i.quantity), i.minStockAlert, i.costPrice, i.unitPrice,
          r2(sold30.get(i.id) || 0), last ? Math.floor((nowMs - last) / DAY) : null, i.expiryDate || null, i.supplierName || null,
        ];
      }),
      itemsOmitted: Math.max(0, items.length - maxItems),
      reorderNow: reorder.map((r) => ({
        item: r.itemName, branch: r.locationName, onHand: r.quantityOnHand, dailySales: r2(r.averageDailyVelocity),
        leadTimeDays: r.leadTimeDays, reorderPoint: r.reorderPoint, orderQty: r.recommendedOrderQuantity, costETB: Math.round(r.estimatedCost), urgency: r.urgency,
      })),
      expiringSoon: items
        .filter((i) => i.expiryDate && (new Date(i.expiryDate).getTime() - nowMs) / DAY <= Math.max(profile.expiry.warnDays, 30))
        .slice(0, 30)
        .map((i) => ({ item: i.name, batch: i.batchNumber, expiry: i.expiryDate, qty: i.quantity, valueETB: Math.round(i.quantity * i.costPrice) })),
      customerCredit: {
        outstandingETB: Math.round(credit.reduce((s, r) => s + r.remainingAmount, 0)),
        openAccounts: credit.length,
        overdueAccounts: overdue.length,
        overdueETB: Math.round(overdue.reduce((s, r) => s + r.remainingAmount, 0)),
        largestBalances: [...credit].sort((a, b) => b.remainingAmount - a.remainingAmount).slice(0, 5)
          .map((r) => ({ customer: r.customerName, owesETB: Math.round(r.remainingAmount), due: r.dueDate })),
      },
      suppliers: suppliers.slice(0, 30).map((s) => ({ name: s.name, leadTimeDays: s.leadTimeDays })),
    };
  };

  const businessRules = {
    reorderCoverDays: profile.reorder.coverDays,
    safetyFactor: profile.reorder.safetyFactor,
    defaultLeadTimeDays: profile.reorder.defaultLeadTimeDays,
    roundOrdersToPack: profile.reorder.roundToPack,
    expiryTracked: profile.expiry.tracked,
    expiryRequired: profile.expiry.required,
    expiredStockBlockedFromSale: profile.expiry.blockExpiredIssue,
    expiryWarningDays: profile.expiry.warnDays,
    fractionalQuantities: profile.fractionalQty,
    creditTermDays: profile.credit.termDays,
    creditLimitPerCustomerETB: profile.credit.limitPerCustomer,
  };
  const ownerNotes = companyProfile.copilotNotes || '';

  const handleSend = async (overridePrompt?: string) => {
    const textToSend = (overridePrompt || input).trim();
    if (!textToSend || loading) return;

    const userMessage: ChatMessage = {
      id: 'msg-' + Date.now(),
      role: 'user',
      content: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const newHistory = [...messages, userMessage];
    setMessages(newHistory);
    setInput('');
    setLoading(true);

    // Filter out client-side welcome message to prevent English language bias
    const apiMessages = trimHistory(
      newHistory.filter((m) => !m.id.startsWith('welcome') && !m.id.startsWith('err-'))
    );

    try {
      // Inside a Claude artifact there is no Express/Gemini backend: ask Claude
      // through the artifact's `sample` capability instead.
      const claudeSample = await getClaudeSample();
      if (claudeSample) {
        const turns = (apiMessages.length > 0 ? apiMessages : [{ role: 'user', content: textToSend }]).map((m) => ({
          role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: m.content,
        }));
        while (turns.length && turns[0].role !== 'user') turns.shift();
        const rules = buildCopilotSystemPrompt({ language, businessType, inventoryContext: buildContext(), businessRules, ownerNotes });
        const replyId = 'reply-' + Date.now();
        const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        let started = false;
        const { text } = await claudeSample([{ role: 'user', content: rules }, ...turns], {
          cache: false,
          modelTier: modelMode === 'fast' ? 'quick' : modelMode === 'complex' ? 'complex' : 'default',
          onText: ({ text: partial }: { text: string }) => {
            setMessages((prev) => {
              if (!started) {
                started = true;
                return [...prev, { id: replyId, role: 'model', content: partial, timestamp: ts }];
              }
              return prev.map((m) => (m.id === replyId ? { ...m, content: partial } : m));
            });
          },
        });
        setMessages((prev) =>
          started
            ? prev.map((m) => (m.id === replyId ? { ...m, content: text } : m))
            : [...prev, { id: replyId, role: 'model', content: text, timestamp: ts }]
        );
        return;
      }

      if (!user) throw Object.assign(new Error('Not signed in'), { code: 'sign_in' });
      const idToken = await user.getIdToken();
      let maxItems = 150;
      let inventoryContext = buildContext(maxItems);
      while (maxItems > 10 && JSON.stringify(inventoryContext).length > MAX_CONTEXT_CHARS) {
        maxItems = Math.floor(maxItems * 0.75);
        inventoryContext = buildContext(maxItems);
      }
      // Packaged apps (Android/Windows) call the hosted server; the web app uses its own origin.
      const res = await fetch(`${import.meta.env.VITE_API_BASE || ''}/api/gemini/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          messages: apiMessages.length > 0 ? apiMessages : [{ role: 'user', content: textToSend }],
          modelMode,
          inventoryContext,
          businessRules,
          ownerNotes,
          language,
          businessType,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const code = { 401: 'sign_in', 403: 'verify_email', 429: 'rate_limited' }[res.status];
        throw Object.assign(new Error(errorData.error || `Server responded with ${res.status}`), { code });
      }

      const data = await res.json();
      const botReply: ChatMessage = {
        id: 'reply-' + Date.now(),
        role: 'model',
        content: data.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, botReply]);
    } catch (err: any) {
      console.error('Chat error:', err);
      const claudeHint: Record<string, string> = {
        not_granted: t('copilot_err_not_granted'),
        rate_limited: t('copilot_err_rate_limited'),
        sampling_disabled: t('copilot_err_unavailable'),
        sign_in: t('copilot_err_sign_in'),
        verify_email: t('copilot_err_verify_email'),
      };
      const detail = (err?.code && claudeHint[err.code]) || err?.message;
      const errorReply: ChatMessage = {
        id: 'err-' + Date.now(),
        role: 'model',
        content: detail ? `${t('copilot_error_fallback')} (${detail})` : t('copilot_error_fallback'),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorReply]);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (content: string, id: string) => {
    navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const clearChat = () => {
    setMessages([
      {
        id: 'welcome-' + Date.now(),
        role: 'model',
        content: getWelcomeMessage(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const getBusinessPrompts = () => {
    if (language === 'am') {
      switch (businessType) {
        case 'pharmacy':
          return [
            'ሊያልቁ የቀረቡ መድኃኒቶችን መርምርና የግዢ በጀቱን በብር አስላ',
            'የኢንሱሊንና የ2–8°C ቀዝቃዛ መድኃኒቶች አያያዝ መመሪያን አብራራ',
            'ለፈጣን የህመም ማስታገሻዎች የመሙያ ደረጃ (ROP) አስላ',
            'የፋርማሲ ብክነትንና የEFDA ባች ስህተትን እንዴት እንቀንሳለን?',
          ];
        case 'building':
          return [
            'የ12ሚሜ ፌሮ ብረትና የሲሚንቶ ክምችት ዋጋ በብር አስላ',
            'የሲሚንቶ የእርጥበት መጠበቂያና የFIFO አወጣጥ እቅድ አዘጋጅ',
            'ለ11 ቶን አይሱዙ መኪና የሲሚንቶና የብሎኬት ጭነት መጠን መርምር',
            'ለግንባታ ተቋራጮች የጅምላ ዱቤና የግዢ ትዕዛዝ ምክር ስጥ',
          ];
        case 'supermarket':
          return [
            'የወተት፣ ዳቦና አትክልት የመበላሸት ስጋትን መርምርና ምክር ስጥ',
            'ለሳምንቱ መጨረሻ ከፍተኛ ሽያጭ የመደርደሪያ ማደራጃ መርሐ ግብር አዘጋጅ',
            'የምግብ ዘይትና ሩዝ የትርፍ ህዳግ በብር አስላ',
            'ለጅምላ አቅራቢዎች የሚላክ የግዢ ትዕዛዝ ረቂቅ ጻፍ',
          ];
        case 'minimarket':
          return [
            'በየቀኑ በፍጥነት የሚያልቁ የውሃና የዳቦ ምርቶችን መርምር',
            'በአነስተኛ ቦታ ከፍተኛ ገቢ የሚያመጡ ምርቶችን እንዴት እናቀናጅ?',
            'ለዛሬ ማታ የመጋዘን መሙያ አነስተኛ የግዢ ትዕዛዝ ረቂቅ አዘጋጅ',
            'የቴሌብር እና የዕለታዊ ዱቤ መቆጣጠሪያ ምክር ስጥ',
          ];
        case 'shop':
          return [
            'የቆዳ ጫማና የልብስ መጠኖችን (S–XXL) ክፍተት መርምር',
            'ቀርፋፋ የሆኑ ዕቃዎችን በ25% ቅናሽ ብንሸጥ ምን ያህል ብር ይመለሳል?',
            'ለደንበኛ የሚላክ ፕሮፎርማ አዘጋጅ',
            'ለፈጣን የችርቻሮ ሽያጭ የመሙያ ደረጃ አስላ',
          ];
        case 'store':
          return [
            'የመጋዘን ፓሌት አጠቃቀምና የሞጆ ደረቅ ወደብ የማድረሻ ጊዜ አስላ',
            'ለጅምላ ክምችት አነስተኛ የትዕዛዝ መጠን (MOQ) እና የቅናሽ እርከን አዘጋጅ',
            'ከአከፋፋዮች ጋር የጅምላ ዋጋ ድርድር ደብዳቤ ጻፍ',
            'የFIFO እና የFEFO የመጋዘን ማውጫ ፕሮቶኮልን አብራራ',
          ];
        default:
          return [
            'አነስተኛ ክምችት ያላቸውን ዕቃዎች መርምርና የግዢ በጀቱን በብር ስጥ',
            'የቅርንጫፎች ስርጭትንና የማጓጓዣ ወጪን በብር መርምር',
            'የክምችት ማቆያ ወጪን በ15% ለመቀነስ ምን እርምጃ መውሰድ አለብን?',
            'ለአቅራቢ የግዢ ትዕዛዝ ረቂቅ አዘጋጅ እና የዋጋ ድርድር ምክር ስጥ',
          ];
      }
    }

    if (language === 'om') {
      switch (businessType) {
        case 'pharmacy':
          return [
            'Qorichoota yeroon isaanii dhumachuuf jedhu qoriitii baajata bittaa Birriin shallagi',
            'Qajeelfama eegumsa qorichoota qorraa (insulin 2–8°C) naaf ibsi',
            'Sadarkaa irra deebiin ajajuu (ROP) qorichoota saffisaan gurguramanii shallagi',
            'Qisaasa\'ina qorichaa fi dogoggora EFDA akkamitti hir\'isna?',
          ];
        case 'building':
          return [
            'Gatii sibiila rebar 12mm fi simintoo kuusaa Birriin shallagi',
            'Tooftaa eegumsa simintoo fi itti fayyadama FIFO qopheessi',
            'Fe\'umsa Isuzu FSR (11T) simintoo fi bilookettii naaf madaali',
            'Kontiraaktarootaaf liqii daldalaa fi ajaja bittaa (PO) qopheessi',
          ];
        case 'supermarket':
        case 'minimarket':
          return [
            'Meeshaalee nyaataa fi aannanii saffisaan gurguraman qori',
            'Bu\'aa gurgurtaa zayitaa fi ruuzii Birriin akkamitti daballa?',
            'Ajaja bittaa ariifachiisaa dhiyeessitootaaf wixinee qopheessi',
            'Qisaasa\'ina meeshaalee yeroo gabaabaa akkamitti to\'anna?',
          ];
        case 'store':
          return [
            'Itti fayyadama iddoo paaleetii fi yeroo geejjibaa Modjoo shallagi',
            'Safara ajaja xiqqaa (MOQ) fi hir\'isa gatii jumlaa qopheessi',
            'Dhiyeessitootaaf xalayaa marii gatii jumlaa barreessi',
            'Sirna baasii kuusaa FIFO fi FEFO naaf ibsi',
          ];
        default:
          return [
            'Meeshaalee kuusaa keessatti xiqqaatan qoriitii gorsa bittaa kenni',
            'Bu\'aa gatii bittaa fi gurgurtaa gidduu jiru akkamitti daballa?',
            'Dhiyeessitoota keenyaaf wixinee ajaja bittaa qopheessi',
            'Baasii qabeenya kuusaa eeguu 15% akkamitti hir\'isna?',
          ];
      }
    }

    if (language === 'ti') {
      switch (businessType) {
        case 'pharmacy':
          return [
            'ክውድኡ ዝቐረቡ መድሃኒታት መርሚርካ በጀት ዕድጊት ብብር ሕሰበለይ',
            'ናይ ኢንሱሊንን ዝሑል መድሃኒታትን (2–8°C) ኣተሓሕዛ ግለጸለይ',
            'ንቀልጢፎም ዝሽየጡ መድሃኒታት ደረጃ ምምላእ (ROP) ሕሰበለይ',
            'ብኽነት መድሃኒትን ጌጋ EFDAን ብኸመይ ንቕንሶ?',
          ];
        case 'building':
          return [
            'ናይ 12ሚሜ ፌሮ ሓጺንን ሲሚንቶን ዋጋ ብብር ሕሰበለይ',
            'ምክልኻል ጠሊ ሲሚንቶን ስርዓት FIFOን መደብ ኣዳሉ',
            'ጽዕነት ኣይሱዙ (11 ቶን) ሲሚንቶን ብሎኬትን መርምረለይ',
            'ንኮንትራክተራት ትእዛዝ ዕድጊት (PO) ኣዳሉ',
          ];
        case 'supermarket':
        case 'minimarket':
          return [
            'ምህርቲ ጸባን ሕብስትን ንኸይበላሾ ዝሕግዝ ምኽሪ ሃበኒ',
            'ዋጋ ዘይቲ ምግብን ሩዝን ብብር ከመይ ንመሓይሾ?',
            'ትእዛዝ ዕድጊት (PO) ንኣቕረብቲ ኣዳሉ',
            'ናይ መደርደሪያ ምድላውን ቀልጢፎም ዝሽየጡ ዕቃታትን ግለጸለይ',
          ];
        case 'store':
          return [
            'ኣጠቓቕማ ቦታ ፓሌትን ግዜ መጎዓዝያ ሞጆን ሕሰብ',
            'ዝተሓተ መጠን ትእዛዝ (MOQ) ንኣቕረብቲ ኣዳሉ',
            'ደብዳቤ ምምሕያሽ ዋጋ ጅምላ ንኣቕረብቲ ጸሓፍ',
            'ስርዓት ምውጻእ መኽዘን FIFOን FEFOን ግለጽ',
          ];
        default:
          return [
            'ክውድኡ ዝቐረቡ ዕቃታት መርሚርካ በጀት ዕድጊት ብብር ሕሰበለይ',
            'ትእዛዝ ዕድጊት (PO) ንኣቕረብቲ ኣዳሉ',
            'ክምችት ንምምሕዳር ዘኽእል ጽቡቕ ሜላታት ግለጸለይ',
            'ዋጋታት መሸጣን መኽሰብን ብኸመይ ንውስኽ?',
          ];
      }
    }

    if (language === 'so') {
      switch (businessType) {
        case 'pharmacy':
          return [
            'Baar dawooyinka dhicitaanka ku dhow oo xisaabi miisaaniyadda iibsiga oo Birr ah',
            'Sharax nidaamka qaboojinta insulin-ta iyo tallaalka (2–8°C)',
            'Xisaabi heerka dib-u-dalabka (ROP) dawooyinka dhaqsaha u baxa',
            'Sideen u yarayn karnaa khasaaraha dawooyinka dhaca?',
          ];
        case 'building':
          return [
            'Xisaabi qiimaha birta 12mm iyo shamiitada ee kaydka ku jira oo Birr ah',
            'Deji qorshe FIFO ah si shamiitada qoyaanka looga ilaaliyo',
            'Hubi culeyska baabuurka Isuzu FSR (11T) ee shamiitada iyo bulukeetiga',
            'U qor dalab iib (PO) oo alaabta dhismaha',
          ];
        case 'supermarket':
        case 'minimarket':
          return [
            'Falanqee caanaha, rootiga iyo khudaarta si looga hortago khasaaraha',
            'Sideen u kordhin karnaa faa’iidada saliidda iyo bariiska?',
            'Qor dalab iib ah oo loo dirayo ganacsatada jumlada',
            'Talo ka bixi diyaarinta khaanadaha dhammaadka toddobaadka',
          ];
        case 'store':
          return [
            'Xisaabi isticmaalka booska pallet-ka iyo waqtiga keenista dekadda Modjo',
            'Deji heerka ugu yar ee dalabka (MOQ) iyo qiimo dhimista jumlada',
            'Qor warqad gorgortan qiimo oo loo dirayo alaab-qeybiyeyaasha',
            'Sharax faraqa u dhexeeya FIFO iyo FEFO ee bakhaarka weyn',
          ];
        default:
          return [
            'Baar alaabta ku dhow inay dhammaato oo bixi miisaaniyad dib-u-buuxin oo Birr ah',
            'Qor qoraal dalab iib ah oo loo dirayo ganacsadaha',
            'Sideen kharashka haynta kaydka u dhimi karnaa 15%?',
            'Sharax habka ugu fiican ee maareynta alaabta iyo qiimaynta',
          ];
      }
    }

    switch (businessType) {
      case 'pharmacy':
        return [
          'Audit batches expiring within 90 days & calculate ETB replacement cost',
          'Review WHO 2°C–8°C cold-chain protocol for our insulin vials',
          'Calculate reorder point (ROP) for fast-moving antibiotics & analgesics',
          'Give EFDA compliance steps to cut pharmaceutical shrinkage',
        ];
      case 'building':
        return [
          'Audit cement & steel rebar stock levels and estimate ETB restock budget',
          'Plan 50kg cement FIFO rotation before 60-day hydration curing risk',
          'Verify Isuzu FSR (11T) load mix for cement bags + HCB blocks',
          'Draft a wholesale factory PO for rebar & galvanized roofing sheets',
        ];
      case 'supermarket':
        return [
          'Identify fresh dairy & bakery spoilage risk & optimal ETB markdowns',
          'Plan high-turnover weekend aisle restock schedule',
          'Compare gross ETB margins across cooking oil, rice, and coffee SKUs',
          'Draft supplier PO for fast-moving FMCG replenishment',
        ];
      case 'minimarket':
        return [
          'Prioritize morning crate restocks for water, bread, dairy, and soft drinks',
          'Calculate cash margin recovery & Telebirr turnover on our fast movers',
          'Draft a compact 48-hour express restock PO in ETB',
          'Identify slow items tying up counter shelf space',
        ];
      case 'shop':
        return [
          'Audit apparel & footwear size-run gaps (S–XXL / EU 39–45)',
          'Calculate ETB cash unlocked from a 25% seasonal clearance markdown',
          'Draft a customer proforma invoice for wholesale boutique buyers',
          'Identify highest-margin SKUs to reorder before peak season',
        ];
      case 'store':
        return [
          'Audit pallet bay capacity & inbound container lead times',
          'Formulate MOQ & volume rebate tiers in ETB for B2B buyers',
          'Draft a freight & supplier price renegotiation memo',
          'Optimize FIFO/FEFO picking across our wholesale depots',
        ];
      default:
        return [
          'Audit low stock SKUs and give ETB replenishment budget',
          'Evaluate branch stock distribution & transfer priorities',
          'How can we cut inventory holding cost by 15% in ETB?',
          'Draft a supplier PO and landed-cost negotiation checklist',
        ];
    }
  };

  return (
    <div
      ref={panelRef}
      data-drawer=""
      hidden={!isOpen}
      role="dialog"
      aria-label={t('copilot_btn')}
      style={{ ['--copilot-w' as string]: `${shown.w}px`, ['--copilot-h' as string]: `${shown.h}px` }}
      className="fixed z-50 inset-x-0 bottom-0 h-[82dvh] rounded-t-3xl sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[var(--copilot-w)] sm:h-[var(--copilot-h)] sm:rounded-3xl terit-modal flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 transition-colors shadow-2xl"
    >
      {/* Drag the top-left corner to resize (tablet and desktop) */}
      <div
        onPointerDown={startResize}
        onDoubleClick={cycleSize}
        role="separator"
        aria-label={t('copilot_resize')}
        title={t('copilot_resize')}
        className="hidden sm:flex absolute left-2 top-2 w-5 h-5 z-20 cursor-nwse-resize items-start justify-start p-0.5 group"
      >
        <span className="w-2.5 h-2.5 border-l-2 border-t-2 rounded-tl-md border-slate-400/60 group-hover:border-amber-500 transition-colors" />
      </div>
      {/* Top Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 bg-white/90 dark:bg-slate-950/60 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <BotMessageSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-sm flex flex-wrap items-center gap-1.5 min-w-0">
              <span>{t('copilot_btn')}</span>
              <span title={activeNicheLabel} className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 whitespace-nowrap truncate max-w-full">
                {activeNicheLabel}
              </span>
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
              {t('copilot_header_subtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsTeachOpen((v) => !v)}
            aria-expanded={isTeachOpen}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isTeachOpen || ownerNotes
                ? 'text-amber-700 dark:text-amber-300 bg-amber-500/15'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={t('copilot_teach_title')}
          >
            <GraduationCap className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={cycleSize}
            className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={isWide ? t('copilot_size_smaller') : t('copilot_size_larger')}
            aria-label={isWide ? t('copilot_size_smaller') : t('copilot_size_larger')}
          >
            {isWide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            onClick={clearChat}
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={t('copilot_reset_title')}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={t('copilot_close_title')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {isTeachOpen && (
        <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 bg-amber-50/80 dark:bg-amber-500/5 space-y-2 shrink-0">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <GraduationCap className="w-3.5 h-3.5 text-amber-600" />
              {t('copilot_teach_title')}
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{t('copilot_teach_help')}</p>
          </div>
          <textarea
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value.slice(0, 2000))}
            rows={3}
            placeholder={t('copilot_teach_placeholder')}
            aria-label={t('copilot_teach_title')}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-y"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500 tabular-nums">{notesDraft.length}/2000</span>
            <div className="flex items-center gap-2">
              {notesSaved && <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">{t('copilot_teach_saved')}</span>}
              <button
                type="button"
                onClick={saveNotes}
                disabled={notesDraft.trim() === (companyProfile.copilotNotes || '').trim()}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold cursor-pointer disabled:cursor-not-allowed"
              >
                {t('copilot_teach_save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mode Selector Bar */}
      <div className="px-3.5 py-1.5 bg-slate-100/90 dark:bg-slate-950/40 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <span className="text-[11px] text-slate-600 dark:text-slate-400 font-semibold">{t('copilot_model_engine')}:</span>
        <div className="flex items-center gap-1 p-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-lg shadow-2xs">
          <button
            onClick={() => setModelMode('fast')}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
              modelMode === 'fast'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-400 font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
            title={t('copilot_fast_tooltip')}
          >
            <Zap className="w-3 h-3 text-amber-500" />
            <span>{t('copilot_mode_fast')}</span>
          </button>

          <button
            onClick={() => setModelMode('general')}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
              modelMode === 'general'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-400 font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
            title={t('copilot_general_tooltip')}
          >
            <Sparkles className="w-3 h-3 text-amber-500" />
            <span>{t('copilot_mode_general')}</span>
          </button>

          <button
            onClick={() => setModelMode('complex')}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
              modelMode === 'complex'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-400 font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
            title={t('copilot_complex_tooltip')}
          >
            <Brain className="w-3 h-3 text-amber-500" />
            <span>{t('copilot_mode_complex')}</span>
          </button>
        </div>
      </div>

      {/* Scrollable Message Thread */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3">
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 ${isUser ? 'flex-row-reverse' : ''}`}
            >
              {/* Avatar */}
              <div
                className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                  isUser
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 border border-slate-200 dark:border-slate-700 shadow-2xs'
                }`}
              >
                {isUser ? <User className="w-3.5 h-3.5" /> : <BotMessageSquare className="w-3.5 h-3.5" />}
              </div>

              {/* Message Bubble */}
              <div
                className={`max-w-[85%] rounded-2xl p-3.5 text-xs leading-relaxed ${
                  isUser
                    ? 'bg-amber-500 text-slate-950 font-semibold rounded-tr-none shadow-xs'
                    : 'bg-white dark:bg-slate-800/80 text-slate-900 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 rounded-tl-none space-y-2 shadow-2xs'
                }`}
              >
                <div>{renderFormattedContent(msg.content, isUser)}</div>

                <div
                  className={`flex items-center justify-between text-[10px] mt-1 pt-1 ${
                    isUser
                      ? 'text-slate-800 border-t border-amber-600/30'
                      : 'text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-700/50'
                  }`}
                >
                  <span className="font-mono">{msg.timestamp}</span>
                  {!isUser && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleCopy(msg.content, msg.id)}
                        className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        title={t('copilot_copy_title')}
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 py-2">
            <div className="w-7 h-7 rounded-xl bg-white dark:bg-slate-800 text-amber-500 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
              <BotMessageSquare className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-center gap-2 p-3 rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
              <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
              <span>{t('copilot_analyzing')}</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggested Quick Prompts */}
      <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50/90 dark:bg-slate-950/40 shrink-0">
        <div className="text-[10px] uppercase font-bold tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
          {activeNicheLabel} · {t('copilot_quick_prompts')}:
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {getBusinessPrompts().map((prompt, idx) => (
            <button
              key={idx}
              onClick={() => handleSend(prompt)}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-300 hover:text-amber-800 dark:hover:text-white border border-slate-300 dark:border-slate-700 text-[11px] whitespace-nowrap transition-colors shadow-2xs cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Input Form */}
      <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('copilot_input_placeholder')}
            className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="p-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
