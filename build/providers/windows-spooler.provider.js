"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WindowsSpoolerPrinterProvider = void 0;
const child_process_1 = require("child_process");
const util_1 = require("util");
const koffi_1 = __importDefault(require("koffi"));
const escpos_formatter_1 = require("./escpos.formatter");
const execFileAsync = (0, util_1.promisify)(child_process_1.execFile);
class WindowsSpoolerPrinterProvider {
    winspool = null;
    ensureWinSpool() {
        if (process.platform !== 'win32') {
            throw new Error('Windows Raw Spooler printing is only available on Windows');
        }
        if (this.winspool)
            return this.winspool;
        const DOC_INFO_1W = koffi_1.default.struct('DOC_INFO_1W', {
            pDocName: 'str16',
            pOutputFile: 'str16',
            pDatatype: 'str16',
        });
        const lib = koffi_1.default.load('winspool.drv');
        this.winspool = {
            OpenPrinterW: lib.func('bool __stdcall OpenPrinterW(str16 pPrinterName, _Out_ void **phPrinter, void *pDefault)'),
            ClosePrinter: lib.func('bool __stdcall ClosePrinter(void *hPrinter)'),
            StartDocPrinterW: lib.func('uint32 __stdcall StartDocPrinterW(void *hPrinter, uint32 Level, DOC_INFO_1W *pDocInfo)'),
            EndDocPrinter: lib.func('bool __stdcall EndDocPrinter(void *hPrinter)'),
            StartPagePrinter: lib.func('bool __stdcall StartPagePrinter(void *hPrinter)'),
            EndPagePrinter: lib.func('bool __stdcall EndPagePrinter(void *hPrinter)'),
            WritePrinter: lib.func('bool __stdcall WritePrinter(void *hPrinter, uint8 *pBuf, uint32 cbBuf, _Out_ uint32 *pcWritten)'),
        };
        return this.winspool;
    }
    async listPrinters() {
        if (process.platform !== 'win32') {
            return [];
        }
        const psCommand = 'Get-Printer | Select-Object Name, PortName, DriverName, PrinterStatus, Default | ConvertTo-Json -Compress';
        const { stdout } = await execFileAsync('powershell.exe', [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            psCommand,
        ]);
        const trimmed = (stdout || '').trim();
        if (!trimmed)
            return [];
        const parsed = JSON.parse(trimmed);
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        return rows
            .filter((r) => r && r.Name)
            .map((r) => ({
            name: String(r.Name),
            port: String(r.PortName || ''),
            driver: String(r.DriverName || ''),
            status: String(r.PrinterStatus || 'Normal'),
            isDefault: Boolean(r.Default),
        }));
    }
    async printRaw(printerName, data) {
        if (!printerName) {
            throw new Error('printerName is required');
        }
        const api = this.ensureWinSpool();
        const hPrinterOut = [null];
        const opened = api.OpenPrinterW(printerName, hPrinterOut, null);
        if (!opened || !hPrinterOut[0]) {
            throw new Error(`Failed to open printer "${printerName}"`);
        }
        const hPrinter = hPrinterOut[0];
        try {
            const docInfo = {
                pDocName: 'Uplodd POS Print Job',
                pOutputFile: null,
                pDatatype: 'RAW',
            };
            const jobId = api.StartDocPrinterW(hPrinter, 1, docInfo);
            if (!jobId) {
                throw new Error(`StartDocPrinterW failed for "${printerName}"`);
            }
            try {
                if (!api.StartPagePrinter(hPrinter)) {
                    throw new Error(`StartPagePrinter failed for "${printerName}"`);
                }
                try {
                    const writtenOut = [0];
                    const ok = api.WritePrinter(hPrinter, data, data.length, writtenOut);
                    if (!ok || writtenOut[0] !== data.length) {
                        throw new Error(`WritePrinter wrote ${writtenOut[0]} of ${data.length} bytes`);
                    }
                }
                finally {
                    api.EndPagePrinter(hPrinter);
                }
            }
            finally {
                api.EndDocPrinter(hPrinter);
            }
        }
        finally {
            api.ClosePrinter(hPrinter);
        }
    }
    async printReceipt(payload) {
        const buffer = (0, escpos_formatter_1.buildReceiptEscPos)(payload);
        await this.printRaw(payload.printerName, buffer);
    }
    async printKot(payload) {
        const buffer = (0, escpos_formatter_1.buildKotEscPos)(payload);
        await this.printRaw(payload.printerName, buffer);
    }
    async testPrint(printerName) {
        const buffer = (0, escpos_formatter_1.buildTestPrintEscPos)(printerName);
        await this.printRaw(printerName, buffer);
    }
}
exports.WindowsSpoolerPrinterProvider = WindowsSpoolerPrinterProvider;
