import { FormEvent, Suspense, lazy, useEffect, useState } from 'react';
import {
  CreateTicketPayload,
  HiretrackEqlistLookupRecord,
  HiretrackReporterRecord,
  HiretrackStockCheckRecord,
  TicketRecord,
} from '../types';
import { DuplicateTicketError, lookupHiretrackReporters, lookupHiretrackStockCheck } from '../api';

const BarcodeScanner = lazy(async () => {
  const module = await import('./BarcodeScanner');
  return { default: module.BarcodeScanner };
});

interface TicketFormProps {
  onCreate: (payload: CreateTicketPayload) => Promise<TicketRecord>;
}

const EMPTY_FORM: CreateTicketPayload = {
  equipmentName: '',
  serialNumber: '',
  faultDescription: '',
  clientName: '',
  hiretrackItemRef: null,
  hiretrackEquipmentTypeId: null,
  hiretrackEqlistId: null,
  hiretrackEqlistName: null,
  hiretrackJobNo: null,
  hiretrackJobRef: null,
  createdBy: '',
  hiretrackReporterKey: '',
};

function describeLocation(stockCheck: HiretrackStockCheckRecord): string {
  if (stockCheck.status !== 'on_eqlist') {
    return 'На складе, ни на одном проекте';
  }
  const parts = [
    stockCheck.currentJobRef || (stockCheck.currentJobNo ? `Проект ${stockCheck.currentJobNo}` : null),
    stockCheck.currentEqlistName || (stockCheck.currentEqlistId ? `Список ${stockCheck.currentEqlistId}` : null),
    stockCheck.currentClientName,
  ].filter(Boolean);
  return `На проекте: ${parts.join(' / ') || 'текущий проект'}`;
}

export function TicketForm({ onCreate }: TicketFormProps) {
  const [form, setForm] = useState<CreateTicketPayload>(EMPTY_FORM);
  const [reporters, setReporters] = useState<HiretrackReporterRecord[]>([]);
  const [reporterInput, setReporterInput] = useState('');
  const [reportersError, setReportersError] = useState<string | null>(null);
  const [lookupCode, setLookupCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isResolvingEquipment, setIsResolvingEquipment] = useState(false);
  const [eqlistOptions, setEqlistOptions] = useState<HiretrackEqlistLookupRecord[]>([]);
  const [stockCheck, setStockCheck] = useState<HiretrackStockCheckRecord | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasLookupCandidate = Boolean(lookupCode.trim());
  const isMatched = Boolean(form.hiretrackItemRef);
  const isNotFound = stockCheck !== null && !isMatched && !isResolvingEquipment;

  useEffect(() => {
    let cancelled = false;
    lookupHiretrackReporters()
      .then((items) => {
        if (!cancelled) {
          setReporters(items);
          setReportersError(null);
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          console.error('reporter lookup failed', caught);
          setReportersError('Не удалось загрузить список сотрудников. Обновите страницу.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function reporterLabel(reporter: HiretrackReporterRecord) {
    return `${reporter.person} [${reporter.role === 'staff' ? 'Staff' : 'Crew'}]`;
  }

  function clearHiretrackMatch(nextStockCheck: HiretrackStockCheckRecord | null = null) {
    setForm((current) => ({
      ...current,
      hiretrackItemRef: null,
      hiretrackEquipmentTypeId: null,
      hiretrackEqlistId: null,
      hiretrackEqlistName: null,
      hiretrackJobNo: null,
      hiretrackJobRef: null,
    }));
    setEqlistOptions([]);
    setStockCheck(nextStockCheck);
  }

  async function runStockCheck(next: { barcodeRaw?: string | null; serialNumber?: string | null }) {
    setIsResolvingEquipment(true);
    try {
      const result = await lookupHiretrackStockCheck(next);
      if (result.item?.equipmentName) {
        setStockCheck(result);
        setEqlistOptions(result.eqlists);
        setForm((current) => ({
          ...current,
          equipmentName: result.item?.equipmentName || current.equipmentName,
          serialNumber: result.item?.serialNumber || current.serialNumber,
          barcodeRaw: result.item?.barcode || next.barcodeRaw || current.barcodeRaw,
          hiretrackItemRef: result.item?.itemRef ?? null,
          hiretrackEquipmentTypeId: result.item?.equipmentTypeId ?? null,
          hiretrackEqlistId: result.currentEqlistId,
          hiretrackEqlistName: result.currentEqlistName,
          hiretrackJobNo: result.currentJobNo,
          hiretrackJobRef: result.currentJobRef,
        }));
        setMessage(null);
        setError(null);
      } else {
        clearHiretrackMatch(result);
        setForm((current) => ({ ...current, equipmentName: '' }));
        setMessage(null);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось выполнить поиск в HireTrack.');
    } finally {
      setIsResolvingEquipment(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!hasLookupCandidate) {
      setError('Отсканируйте штрихкод или введите серийный номер.');
      return;
    }
    if (!stockCheck && !isResolvingEquipment) {
      setError('Сначала нажмите «Найти», чтобы найти оборудование в HireTrack.');
      return;
    }
    if (!form.equipmentName.trim()) {
      setError('Укажите название оборудования.');
      return;
    }
    if (!form.hiretrackReporterKey || !form.createdBy) {
      setError('Выберите сотрудника из списка HireTrack (Staff/Crew).');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    setMessage(null);

    try {
      const created = await onCreate(form);
      setMessage(`Создана заявка ${created.ticketNumber}`);
      setForm(EMPTY_FORM);
      setReporterInput('');
      setLookupCode('');
      setEqlistOptions([]);
      setStockCheck(null);
    } catch (caught) {
      if (caught instanceof DuplicateTicketError) {
        const ticket = caught.ticket;
        setError(
          `Заявка ${ticket.ticketNumber} уже активна: статус ${ticket.status}, создана ${new Date(ticket.createdAt).toLocaleString('ru-RU')} (${ticket.createdBy}). Она выделена в списке.`
        );
      } else {
        setError(caught instanceof Error ? caught.message : 'Не удалось создать заявку.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="ticket-form" onSubmit={handleSubmit}>
      {isScannerOpen ? (
        <Suspense fallback={<div className="scanner-loading">Загрузка сканера...</div>}>
          <BarcodeScanner
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
            onUse={(scanResult) => {
              const next = {
                barcodeRaw: scanResult.raw,
                barcodeType: scanResult.barcodeType,
              };
              setForm((current) => ({
                ...current,
                ...next,
                serialNumber: scanResult.raw,
                hiretrackItemRef: null,
                hiretrackEquipmentTypeId: null,
                hiretrackEqlistId: null,
                hiretrackEqlistName: null,
                hiretrackJobNo: null,
                hiretrackJobRef: null,
              }));
              setLookupCode(scanResult.raw);
              setEqlistOptions([]);
              setMessage(null);
              setError(null);
              setIsScannerOpen(false);
              void runStockCheck({ barcodeRaw: next.barcodeRaw, serialNumber: null });
            }}
          />
        </Suspense>
      ) : null}

      <div className="form-header">
        <h2>Новая заявка на ремонт</h2>
      </div>

      <div className="form-grid">
        <label className="full">
          Штрихкод или серийный номер
          <div className="serial-input-row">
            <input
              value={lookupCode}
              onChange={(event) => {
                const value = event.target.value;
                clearHiretrackMatch();
                setLookupCode(value);
                setForm((current) => ({
                  ...current,
                  barcodeRaw: value || null,
                  serialNumber: value,
                }));
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && lookupCode.trim()) {
                  event.preventDefault();
                  void runStockCheck({ barcodeRaw: lookupCode.trim(), serialNumber: null });
                }
              }}
              placeholder="Введите код или нажмите «Сканировать»"
              autoComplete="off"
              inputMode="text"
            />
            <button
              type="button"
              className="scanner-trigger"
              onClick={() => {
                const code = lookupCode.trim();
                if (code) {
                  void runStockCheck({ barcodeRaw: code, serialNumber: null });
                } else {
                  setIsScannerOpen(true);
                }
              }}
              disabled={isResolvingEquipment}
            >
              {isResolvingEquipment ? 'Поиск...' : lookupCode.trim() ? 'Найти' : 'Сканировать'}
            </button>
          </div>
        </label>

        {isResolvingEquipment ? <div className="equipment-card is-pending full">Ищу в HireTrack...</div> : null}

        {isMatched && stockCheck && !isResolvingEquipment ? (
          <div className="equipment-card is-found full">
            <div className="equipment-card-name">{form.equipmentName}</div>
            <div className="equipment-card-meta">{describeLocation(stockCheck)}</div>
          </div>
        ) : null}

        {isNotFound ? (
          <>
            <div className="warning-banner full">
              Оборудование с таким кодом не найдено в HireTrack. Проверьте код или укажите название вручную.
            </div>
            <label className="full">
              Название оборудования
              <input
                value={form.equipmentName || ''}
                onChange={(event) => setForm((current) => ({ ...current, equipmentName: event.target.value }))}
                autoComplete="off"
              />
            </label>
          </>
        ) : null}

        {eqlistOptions.length > 1 ? (
          <label className="full">
            Проект / список
            <select
              value={form.hiretrackEqlistId ?? ''}
              onChange={(event) => {
                const nextId = event.target.value ? Number(event.target.value) : null;
                const selected = eqlistOptions.find((item) => item.eqlistId === nextId) || null;
                setForm((current) => ({
                  ...current,
                  hiretrackEqlistId: nextId,
                  hiretrackEqlistName: selected?.eqlistName ?? null,
                  hiretrackJobNo: selected?.jobNo ?? null,
                  hiretrackJobRef: selected?.jobRef ?? null,
                }));
              }}
            >
              <option value="">Без привязки к списку</option>
              {eqlistOptions.map((item) => (
                <option key={item.eqlistId} value={item.eqlistId}>
                  {item.isCurrent ? '[Текущий] ' : ''}
                  {item.jobRef ? `${item.jobRef} - ` : ''}
                  {item.eqlistName || `Список ${item.eqlistId}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="full">
          Что случилось
          <textarea
            value={form.faultDescription || ''}
            onChange={(event) => setForm((current) => ({ ...current, faultDescription: event.target.value }))}
            required
            rows={4}
            placeholder="Опишите неисправность"
          />
        </label>

        <label className="full">
          Кто сообщил
          <input
            value={reporterInput}
            onChange={(event) => {
              const value = event.target.value;
              const selected = reporters.find((reporter) => reporterLabel(reporter) === value) || null;
              setReporterInput(value);
              setForm((current) => ({
                ...current,
                createdBy: selected?.person || '',
                hiretrackReporterKey: selected?.key || '',
              }));
            }}
            list="hiretrack-reporters"
            placeholder="Начните вводить имя"
            autoComplete="off"
            required
          />
          <datalist id="hiretrack-reporters">
            {reporters.map((reporter) => (
              <option key={reporter.key} value={reporterLabel(reporter)} />
            ))}
          </datalist>
          {reportersError ? <small className="field-error">{reportersError}</small> : null}
        </label>

        {isMatched ? (
          <details className="tech-details full">
            <summary>Технические данные</summary>
            <dl>
              <dt>Штрихкод</dt>
              <dd>{form.barcodeRaw || '-'}</dd>
              <dt>Серийный номер</dt>
              <dd>{form.serialNumber || '-'}</dd>
              <dt>HT ItemRef</dt>
              <dd>
                {form.hiretrackItemRef}
                {form.hiretrackEquipmentTypeId ? ` (тип ${form.hiretrackEquipmentTypeId})` : ''}
              </dd>
            </dl>
          </details>
        ) : null}
      </div>

      <div className="form-footer">
        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Создаю...' : 'Создать заявку'}
        </button>
        {message ? <span className="success-text">{message}</span> : null}
        {error ? <span className="error-text">{error}</span> : null}
      </div>
    </form>
  );
}
