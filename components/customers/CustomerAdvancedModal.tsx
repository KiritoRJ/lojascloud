import React, { useMemo, useState } from 'react';
import {
  Cake,
  CheckCircle2,
  Download,
  GitMerge,
  MessageSquare,
  Upload,
  X,
} from 'lucide-react';
import { Customer, AppSettings } from '../../types';
import { getWhatsAppDirectUrl } from '../../utils';
import {
  digitsOnly,
  exportCustomersCsv,
  findDuplicateCustomers,
  formatCpfCnpj,
  formatPhoneBR,
  mergeTwoCustomers,
  CustomerCreditScoreResult,
  CustomerMetrics,
} from '../../utils/customerCredit';

interface CustomerAdvancedModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: Customer[];
  enrichedRows: Array<{
    customer: Customer;
    metrics: CustomerMetrics;
    score: CustomerCreditScoreResult;
  }>;
  tenantId: string;
  settings: AppSettings;
  onSaveCustomers: (customers: Customer[]) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
}

export const CustomerAdvancedModal: React.FC<CustomerAdvancedModalProps> = ({
  isOpen,
  onClose,
  customers,
  enrichedRows,
  tenantId,
  settings,
  onSaveCustomers,
  onDeleteCustomer,
}) => {
  const [tab, setTab] = useState<'export' | 'import' | 'duplicates' | 'birthdays'>('export');
  const [importPreview, setImportPreview] = useState<Customer[]>([]);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [mergingKey, setMergingKey] = useState<string | null>(null);

  const duplicates = useMemo(() => findDuplicateCustomers(customers), [customers]);

  const currentMonth = new Date().getMonth() + 1;
  const birthdays = useMemo(() => {
    return customers.filter((c) => {
      if (c.isDeleted || !c.birthDate) return false;
      const parts = c.birthDate.split('-');
      if (parts.length !== 3) return false;
      return parseInt(parts[1], 10) === currentMonth;
    });
  }, [customers, currentMonth]);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMessage(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '').replace(/^\uFEFF/, '');
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        if (lines.length < 2) {
          setImportMessage('Arquivo vazio ou sem linhas de dados.');
          return;
        }
        const sep = lines[0].includes(';') ? ';' : ',';
        const parseLine = (line: string) => {
          const out: string[] = [];
          let cur = '';
          let inQ = false;
          for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
              inQ = !inQ;
            } else if (ch === sep && !inQ) {
              out.push(cur.trim());
              cur = '';
            } else {
              cur += ch;
            }
          }
          out.push(cur.trim());
          return out.map((v) => v.replace(/^"|"$/g, ''));
        };

        const headers = parseLine(lines[0]).map((h) => h.toLowerCase());
        const findCol = (keywords: string[]) =>
          headers.findIndex((h) => keywords.some((k) => h.includes(k)));

        const idxName = findCol(['nome', 'name', 'cliente']);
        const idxPhone = findCol(['telefone', 'fone', 'whatsapp', 'celular', 'phone']);
        const idxDoc = findCol(['cpf', 'cnpj', 'documento', 'doc']);
        const idxEmail = findCol(['email', 'e-mail']);
        const idxAddr = findCol(['endereco', 'endereço', 'address', 'rua']);
        const idxLimit = findCol(['limite', 'credit']);

        if (idxName === -1) {
          setImportMessage('Não foi possível localizar a coluna "Nome" no cabeçalho do CSV.');
          return;
        }

        const existingKeys = new Set(
          customers
            .filter((c) => !c.isDeleted)
            .map((c) => digitsOnly(c.phoneNumber) || c.name.trim().toLowerCase())
        );

        const parsed: Customer[] = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = parseLine(lines[i]);
          const name = (cols[idxName] || '').trim();
          if (!name) continue;
          const rawPhone = idxPhone >= 0 ? cols[idxPhone] || '' : '';
          const key = digitsOnly(rawPhone) || name.toLowerCase();
          if (existingKeys.has(key)) continue;
          existingKeys.add(key);

          const rawLimit = idxLimit >= 0 ? parseFloat((cols[idxLimit] || '0').replace(',', '.')) : 0;
          parsed.push({
            id: `C_IMP_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
            tenantId,
            name,
            phoneNumber: formatPhoneBR(rawPhone),
            document: idxDoc >= 0 ? formatCpfCnpj(cols[idxDoc]) : '',
            email: idxEmail >= 0 ? (cols[idxEmail] || '').trim() : '',
            address: idxAddr >= 0 ? (cols[idxAddr] || '').trim() : '',
            creditLimit: !Number.isNaN(rawLimit) && rawLimit > 0 ? rawLimit : 0,
            creditStatus: 'aprovado',
            creditLedger: [],
            notesHistory: [],
            origin: 'Importação CSV',
            createdAt: new Date().toISOString(),
          });
        }

        setImportPreview(parsed);
        setImportMessage(
          parsed.length > 0
            ? `${parsed.length} cliente(s) novo(s) pronto(s) para importar.`
            : 'Todos os clientes do arquivo já estão cadastrados.'
        );
      } catch {
        setImportMessage('Falha ao ler arquivo CSV. Verifique a codificação UTF-8.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-3xl rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[90vh] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-slate-900">
              Ferramentas Avançadas de Clientes
            </h3>
            <p className="text-xs text-slate-500">
              Exportação, importação em lote, higienização de duplicados e aniversariantes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
            aria-label="Fechar"
          >
            <X size={20} />
          </button>
        </div>

        <div className="px-5 border-b border-slate-200 flex gap-1 overflow-x-auto no-scrollbar">
          {[
            { id: 'export', label: 'Exportar CSV / Excel', icon: Download },
            { id: 'import', label: 'Importar Planilha', icon: Upload },
            { id: 'duplicates', label: `Duplicados (${duplicates.length})`, icon: GitMerge },
            { id: 'birthdays', label: `Aniversariantes (${birthdays.length})`, icon: Cake },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as any)}
                className={`py-3 px-3.5 text-xs font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon size={14} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {tab === 'export' && (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <p className="text-sm font-semibold text-slate-900">
                  Exportar Relatório Completo de Clientes e Crédito
                </p>
                <p className="text-xs text-slate-600">
                  Gera arquivo CSV compatível com Microsoft Excel contendo nome, telefones, CPF/CNPJ,
                  endereço estruturado, score interno (0–1000), limite aprovado, saldo em aberto e total gasto.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => exportCustomersCsv(enrichedRows)}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2"
                >
                  <Download size={15} />
                  <span>Exportar Lista Filtrada ({enrichedRows.length})</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'import' && (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <p className="text-sm font-semibold text-slate-900">Importar Clientes via CSV</p>
                <p className="text-xs text-slate-600">
                  Envie um arquivo <code>.csv</code> com cabeçalho contendo colunas como{' '}
                  <strong>Nome</strong>, <strong>Telefone</strong>, <strong>CPF</strong>,{' '}
                  <strong>Endereco</strong>, <strong>Email</strong> ou <strong>Limite</strong>.
                  Clientes já existentes com o mesmo telefone ou nome são ignorados automaticamente.
                </p>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileUpload}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-slate-900 file:text-white hover:file:bg-slate-800 pt-2"
                />
              </div>

              {importMessage && (
                <p className="text-xs font-medium text-blue-700">{importMessage}</p>
              )}

              {importPreview.length > 0 && (
                <div className="space-y-3">
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
                    {importPreview.slice(0, 30).map((c) => (
                      <div key={c.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-900">{c.name}</span>
                        <span className="text-slate-500 tabular-nums">{c.phoneNumber || c.document || 'Sem contato'}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await onSaveCustomers([...importPreview, ...customers]);
                        setImportPreview([]);
                        setImportMessage('Importação concluída com sucesso!');
                      }}
                      className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
                    >
                      <CheckCircle2 size={15} />
                      <span>Confirmar Importação ({importPreview.length})</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'duplicates' && (
            <div className="space-y-4">
              {duplicates.length === 0 ? (
                <div className="p-8 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs text-slate-500">
                  Nenhum cadastro duplicado identificado por telefone, CPF ou nome.
                </div>
              ) : (
                <div className="space-y-3">
                  {duplicates.map((group) => {
                    const primary = group.customers[0];
                    const others = group.customers.slice(1);
                    return (
                      <div key={group.key} className="p-4 border border-slate-200 rounded-xl space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-amber-700">{group.reason}</p>
                            <p className="text-sm font-semibold text-slate-900">
                              {group.customers.map((c) => c.name).join(' / ')}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={mergingKey === group.key}
                            onClick={async () => {
                              setMergingKey(group.key);
                              try {
                                let merged = primary;
                                for (const sec of others) {
                                  merged = mergeTwoCustomers(merged, sec);
                                }
                                const nextList = customers.map((c) =>
                                  c.id === primary.id ? merged : c
                                );
                                await onSaveCustomers(nextList);
                                for (const sec of others) {
                                  await onDeleteCustomer(sec.id);
                                }
                              } finally {
                                setMergingKey(null);
                              }
                            }}
                            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0"
                          >
                            <GitMerge size={14} />
                            <span>Mesclar Registros</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600">
                          {group.customers.map((c) => (
                            <div key={c.id} className="p-2.5 bg-slate-50 rounded-lg">
                              <p className="font-medium text-slate-800">{c.name}</p>
                              <p className="tabular-nums">{c.phoneNumber || 'Sem telefone'} · {c.document || 'Sem CPF'}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'birthdays' && (
            <div className="space-y-3">
              {birthdays.length === 0 ? (
                <div className="p-8 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs text-slate-500">
                  Nenhum cliente com data de nascimento cadastrada para este mês.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {birthdays.map((c) => {
                    const msg = `Olá ${c.name}! A equipe da ${
                      settings.storeName || 'nossa loja'
                    } deseja um feliz aniversário com muita saúde e sucesso!`;
                    return (
                      <div key={c.id} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900">{c.name}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {c.birthDate?.split('-').reverse().join('/')} · {c.phoneNumber || 'Sem telefone'}
                          </p>
                        </div>
                        {c.phoneNumber && (
                          <a
                            href={getWhatsAppDirectUrl(c.phoneNumber, msg)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium flex items-center gap-1.5"
                          >
                            <MessageSquare size={13} />
                            <span>Parabenizar</span>
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
