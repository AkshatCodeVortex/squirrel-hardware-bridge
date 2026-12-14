import { execFile } from 'child_process';
import { promisify } from 'util';
import koffi from 'koffi';
import {
  IPrinterProvider,
  KotPrintPayload,
  PrinterInfo,
  ReceiptPrintPayload,
} from './printer.interface';
import {
  buildKotEscPos,
  buildReceiptEscPos,
  buildTestPrintEscPos,
} from './escpos.formatter';

const execFileAsync = promisify(execFile);

interface WinSpoolApi {
  OpenPrinterW: (name: string, phPrinter: [unknown], pDefault: unknown) => boolean;
  ClosePrinter: (hPrinter: unknown) => boolean;
  StartDocPrinterW: (hPrinter: unknown, level: number, docInfo: any) => number;
  EndDocPrinter: (hPrinter: unknown) => boolean;
  StartPagePrinter: (hPrinter: unknown) => boolean;
  EndPagePrinter: (hPrinter: unknown) => boolean;
  WritePrinter: (hPrinter: unknown, pBuf: Buffer, cbBuf: number, pcWritten: [number]) => boolean;
}

export class WindowsSpoolerPrinterProvider implements IPrinterProvider {
  private winspool: WinSpoolApi | null = null;

  private ensureWinSpool(): WinSpoolApi {
    if (process.platform !== 'win32') {
      throw new Error('Windows Raw Spooler printing is only available on Windows');
    }
    if (this.winspool) return this.winspool;

    const DOC_INFO_1W = koffi.struct('DOC_INFO_1W', {
      pDocName: 'str16',
      pOutputFile: 'str16',
      pDatatype: 'str16',
    });

    const lib = koffi.load('winspool.drv');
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

  async listPrinters(): Promise<PrinterInfo[]> {
    if (process.platform !== 'win32') {
      return [];
    }

    const psCommand =
      'Get-Printer | Select-Object Name, PortName, DriverName, PrinterStatus, Default | ConvertTo-Json -Compress';

    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      psCommand,
    ]);

    const trimmed = (stdout || '').trim();
    if (!trimmed) return [];

    const parsed = JSON.parse(trimmed);
    const rows = Array.isArray(parsed) ? parsed : [parsed];

    return rows
      .filter((r: any) => r && r.Name)
      .map((r: any) => ({
        name: String(r.Name),
        port: String(r.PortName || ''),
        driver: String(r.DriverName || ''),
        status: String(r.PrinterStatus || 'Normal'),
        isDefault: Boolean(r.Default),
      }));
  }

  async printRaw(printerName: string, data: Buffer): Promise<void> {
    if (!printerName) {
      throw new Error('printerName is required');
    }

    const api = this.ensureWinSpool();
    const hPrinterOut: [unknown] = [null];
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
          const writtenOut: [number] = [0];
          const ok = api.WritePrinter(hPrinter, data, data.length, writtenOut);
          if (!ok || writtenOut[0] !== data.length) {
            throw new Error(`WritePrinter wrote ${writtenOut[0]} of ${data.length} bytes`);
          }
        } finally {
          api.EndPagePrinter(hPrinter);
        }
      } finally {
        api.EndDocPrinter(hPrinter);
      }
    } finally {
      api.ClosePrinter(hPrinter);
    }
  }

  async printReceipt(payload: ReceiptPrintPayload): Promise<void> {
    const buffer = buildReceiptEscPos(payload);
    await this.printRaw(payload.printerName, buffer);
  }

  async printKot(payload: KotPrintPayload): Promise<void> {
    const buffer = buildKotEscPos(payload);
    await this.printRaw(payload.printerName, buffer);
  }

  async testPrint(printerName: string): Promise<void> {
    const buffer = buildTestPrintEscPos(printerName);
    await this.printRaw(printerName, buffer);
  }
}
