"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildReceiptEscPos = buildReceiptEscPos;
exports.buildKotEscPos = buildKotEscPos;
exports.buildTestPrintEscPos = buildTestPrintEscPos;
const LINE_WIDTH = 48; // Standard 80mm thermal paper (Font A: 48 chars)
// ESC/POS byte constants
const ESC = 0x1b;
const GS = 0x1d;
const CMD = {
    INIT: Buffer.from([ESC, 0x40]),
    ALIGN_LEFT: Buffer.from([ESC, 0x61, 0x00]),
    ALIGN_CENTER: Buffer.from([ESC, 0x61, 0x01]),
    ALIGN_RIGHT: Buffer.from([ESC, 0x61, 0x02]),
    BOLD_ON: Buffer.from([ESC, 0x45, 0x01]),
    BOLD_OFF: Buffer.from([ESC, 0x45, 0x00]),
    SIZE_NORMAL: Buffer.from([GS, 0x21, 0x00]),
    SIZE_DOUBLE_H: Buffer.from([GS, 0x21, 0x01]),
    SIZE_DOUBLE_WH: Buffer.from([GS, 0x21, 0x11]),
    FEED_3: Buffer.from([ESC, 0x64, 0x03]),
    CUT_PARTIAL: Buffer.from([GS, 0x56, 0x42, 0x00]),
};
const txt = (str) => Buffer.from(`${str}\n`, 'ascii');
const dashed = (char = '-') => txt(char.repeat(LINE_WIDTH));
const sanitizeAscii = (value) => String(value ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
const formatRow = (left, right, width = LINE_WIDTH) => {
    const l = sanitizeAscii(left);
    const r = sanitizeAscii(right);
    const space = Math.max(1, width - l.length - r.length);
    if (l.length + r.length + 1 > width) {
        return `${l.slice(0, Math.max(1, width - r.length - 1))} ${r}`;
    }
    return `${l}${' '.repeat(space)}${r}`;
};
const wrapText = (text, width = LINE_WIDTH) => {
    const clean = sanitizeAscii(text);
    if (!clean)
        return [];
    const words = clean.split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
        if (!current) {
            current = word;
        }
        else if (current.length + 1 + word.length <= width) {
            current += ` ${word}`;
        }
        else {
            lines.push(current);
            current = word;
        }
    }
    if (current)
        lines.push(current);
    return lines;
};
function buildReceiptEscPos(payload) {
    const chunks = [CMD.INIT];
    const cp = payload.companyProfile || {};
    // Header
    chunks.push(CMD.ALIGN_CENTER);
    if (cp.company_name) {
        chunks.push(CMD.BOLD_ON, CMD.SIZE_DOUBLE_WH, txt(sanitizeAscii(cp.company_name).toUpperCase()), CMD.SIZE_NORMAL, CMD.BOLD_OFF);
    }
    if (cp.outlet_name) {
        chunks.push(CMD.BOLD_ON, txt(sanitizeAscii(cp.outlet_name).toUpperCase()), CMD.BOLD_OFF);
    }
    if (cp.company_address)
        chunks.push(txt(`Address: ${sanitizeAscii(cp.company_address)}`));
    if (cp.company_phone_code)
        chunks.push(txt(`Phone: ${sanitizeAscii(cp.company_phone_code)}`));
    if (cp.company_email)
        chunks.push(txt(sanitizeAscii(cp.company_email)));
    chunks.push(dashed('='));
    chunks.push(CMD.BOLD_ON, txt(payload.isHold ? 'HOLD ORDER RECEIPT' : 'SALES RECEIPT'), CMD.BOLD_OFF);
    chunks.push(dashed('-'));
    // Order metadata
    chunks.push(CMD.ALIGN_LEFT);
    if (payload.invoiceNo)
        chunks.push(txt(`Invoice: #${sanitizeAscii(payload.invoiceNo)}`));
    if (payload.date)
        chunks.push(txt(`Date: ${sanitizeAscii(payload.date)}`));
    if (payload.cashier)
        chunks.push(txt(`Cashier: ${sanitizeAscii(payload.cashier)}`));
    if (payload.waiter)
        chunks.push(txt(`Waiter: ${sanitizeAscii(payload.waiter)}`));
    if (payload.customer)
        chunks.push(txt(`Customer: ${sanitizeAscii(payload.customer)}`));
    chunks.push(dashed('-'));
    // Item table header: Item (22) Price (9) Qty (7) Total (10) = 48
    chunks.push(CMD.BOLD_ON, txt('Item                  Price   Qty     Total'), CMD.BOLD_OFF);
    chunks.push(dashed('-'));
    for (const item of payload.items || []) {
        const nameLines = wrapText(item.name, 21);
        const priceStr = `P${Number(item.price || 0).toFixed(2)}`.padStart(8);
        const qtyStr = sanitizeAscii(item.qty).slice(0, 6).padStart(6);
        const totalStr = `P${Number(item.total || 0).toFixed(2)}`.padStart(9);
        const firstLineName = (nameLines[0] || '').padEnd(22);
        chunks.push(txt(`${firstLineName}${priceStr} ${qtyStr} ${totalStr}`.slice(0, LINE_WIDTH)));
        for (let i = 1; i < nameLines.length; i++) {
            chunks.push(txt(nameLines[i]));
        }
    }
    chunks.push(dashed('-'));
    chunks.push(CMD.ALIGN_CENTER, CMD.BOLD_ON, txt(`${payload.items?.length || 0} ${(payload.items?.length || 0) === 1 ? 'ITEM SOLD' : 'ITEMS SOLD'}`), CMD.BOLD_OFF, CMD.ALIGN_LEFT);
    chunks.push(dashed('-'));
    // Totals
    chunks.push(CMD.BOLD_ON, txt(formatRow('Subtotal', `P${Number(payload.subtotal || 0).toFixed(2)}`)), CMD.BOLD_OFF);
    chunks.push(dashed('-'));
    chunks.push(txt(formatRow('Discount', `P${Number(payload.discount || 0).toFixed(2)}`)));
    chunks.push(dashed('-'));
    chunks.push(txt(formatRow('Tax', `P${Number(payload.tax || 0).toFixed(2)}`)));
    chunks.push(dashed('-'));
    if (Number(payload.serviceCharge || 0) > 0) {
        chunks.push(txt(formatRow('Service Charge', `P${Number(payload.serviceCharge).toFixed(2)}`)));
        chunks.push(dashed('-'));
    }
    chunks.push(CMD.BOLD_ON, CMD.SIZE_DOUBLE_H, txt(formatRow('Total', `P${Number(payload.total || 0).toFixed(2)}`)), CMD.SIZE_NORMAL, CMD.BOLD_OFF);
    for (const p of payload.payments || []) {
        chunks.push(txt(formatRow(`${p.name} (tendered)`, `P${Number(p.amount || 0).toFixed(2)}`)));
    }
    if (payload.change !== undefined) {
        chunks.push(txt(formatRow('Change', `P${Number(payload.change || 0).toFixed(2)}`)));
    }
    chunks.push(dashed('-'));
    chunks.push(CMD.ALIGN_CENTER, txt('Thank You, HAVE A NICE DAY!'));
    chunks.push(CMD.FEED_3);
    if (payload.cut !== false) {
        chunks.push(CMD.CUT_PARTIAL);
    }
    return Buffer.concat(chunks);
}
function buildKotEscPos(payload) {
    const chunks = [CMD.INIT];
    chunks.push(CMD.ALIGN_CENTER);
    chunks.push(CMD.BOLD_ON, CMD.SIZE_DOUBLE_WH, txt(sanitizeAscii(payload.stationLabel)), CMD.SIZE_NORMAL);
    chunks.push(CMD.SIZE_DOUBLE_WH, txt(sanitizeAscii(payload.orderNumber)), CMD.SIZE_NORMAL, CMD.BOLD_OFF);
    chunks.push(dashed('='));
    chunks.push(CMD.ALIGN_LEFT);
    chunks.push(txt(formatRow('TABLE:', payload.table || 'Take Away')));
    chunks.push(txt(formatRow('WAITER:', payload.waiter || 'N/A')));
    chunks.push(txt(formatRow('TIME:', payload.time || new Date().toLocaleString())));
    chunks.push(dashed('='));
    for (const item of payload.items || []) {
        chunks.push(CMD.BOLD_ON);
        for (const line of wrapText(item.name, LINE_WIDTH)) {
            chunks.push(txt(line));
        }
        chunks.push(CMD.BOLD_OFF);
        if (item.mainProductName) {
            chunks.push(txt(`  Side for: ${sanitizeAscii(item.mainProductName)}`));
        }
        chunks.push(CMD.BOLD_ON, txt(`  QTY: ${sanitizeAscii(item.qty)}`), CMD.BOLD_OFF);
        if (Array.isArray(item.preferences) && item.preferences.length > 0) {
            for (const line of wrapText(`  PREFERENCES: ${item.preferences.join(' | ')}`, LINE_WIDTH)) {
                chunks.push(txt(line));
            }
        }
        if (item.modifier) {
            for (const line of wrapText(`  MODIFIER: ${item.modifier}`, LINE_WIDTH)) {
                chunks.push(txt(line));
            }
        }
        chunks.push(dashed('-'));
    }
    chunks.push(CMD.ALIGN_CENTER, txt('Printed automatically by Uplodd POS'));
    chunks.push(CMD.FEED_3);
    if (payload.cut !== false) {
        chunks.push(CMD.CUT_PARTIAL);
    }
    return Buffer.concat(chunks);
}
function buildTestPrintEscPos(printerName) {
    return Buffer.concat([
        CMD.INIT,
        CMD.ALIGN_CENTER,
        CMD.BOLD_ON,
        CMD.SIZE_DOUBLE_WH,
        txt('UPLODD POS'),
        CMD.SIZE_NORMAL,
        txt('PRINTER TEST TICKET'),
        CMD.BOLD_OFF,
        dashed('-'),
        CMD.ALIGN_LEFT,
        txt(`Printer: ${sanitizeAscii(printerName)}`),
        txt(`Time:    ${new Date().toLocaleString()}`),
        txt('Status:  ESC/POS + Auto-Cut OK'),
        dashed('-'),
        CMD.ALIGN_CENTER,
        txt('Ready for Receipts & KOT'),
        CMD.FEED_3,
        CMD.CUT_PARTIAL,
    ]);
}
