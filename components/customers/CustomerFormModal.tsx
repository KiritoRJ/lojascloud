import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  MapPin,
  Search,
  Tag,
  X,
  Plus,
} from 'lucide-react';
import {
  Customer,
  CustomerAddressDetails,
  CustomerCreditStatus,
} from '../../types';
import {
  digitsOnly,
  fetchAddressByCep,
  formatCep,
  formatCpfCnpj,
  formatPhoneBR,
  formatStructuredAddress,
  isValidCpfCnpj,
} from '../../utils/customerCredit';

interface CustomerFormModalProps {
  isOpen: boolean;
  editingCustomer: Customer | null;
  tenantId: string;
  onClose: () => void;
  onSave: (customer: Customer) => Promise<void>;
}

const PRESET_TAGS = ['VIP', 'Recorrente', 'Crediário', 'Empresa', 'Atacado', 'Indicação'];
const ORIGIN_OPTIONS = ['Balcão', 'Indicação', 'WhatsApp', 'Instagram', 'Google', 'Ordem de Serviço'];
const UF_LIST = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const DRAFT_KEY = 'lojascloud_customer_draft_v2';

export const CustomerFormModal: React.FC<CustomerFormModalProps> = ({
  isOpen,
  editingCustomer,
  tenantId,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [secondaryPhone, setSecondaryPhone] = useState('');
  const [document, setDocument] = useState('');
  const [rgOrIe, setRgOrIe] = useState('');
  const [email, setEmail] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [origin, setOrigin] = useState('Balcão');
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);
  const [tags, setTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState('');

  const [addr, setAddr] = useState<CustomerAddressDetails>({
    cep: '',
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: '',
    reference: '',
  });
  const [legacyAddress, setLegacyAddress] = useState('');

  const [creditLimit, setCreditLimit] = useState('');
  const [creditStatus, setCreditStatus] = useState<CustomerCreditStatus>('aprovado');
  const [notes, setNotes] = useState('');

  const [cepLoading, setCepLoading] = useState(false);
  const [cepFeedback, setCepFeedback] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCepFeedback(null);

    if (editingCustomer) {
      setName(editingCustomer.name || '');
      setPhoneNumber(editingCustomer.phoneNumber || editingCustomer.phone || '');
      setSecondaryPhone(editingCustomer.secondaryPhone || '');
      setDocument(editingCustomer.document || editingCustomer.cpf || editingCustomer.cnpj || '');
      setRgOrIe(editingCustomer.rgOrIe || '');
      setEmail(editingCustomer.email || '');
      setBirthDate(editingCustomer.birthDate || '');
      setOrigin(editingCustomer.origin || 'Balcão');
      setWhatsappOptIn(editingCustomer.whatsappOptIn !== false);
      setTags(editingCustomer.tags || []);
      setAddr({
        cep: editingCustomer.addressDetails?.cep || '',
        street: editingCustomer.addressDetails?.street || '',
        number: editingCustomer.addressDetails?.number || '',
        complement: editingCustomer.addressDetails?.complement || '',
        neighborhood: editingCustomer.addressDetails?.neighborhood || '',
        city: editingCustomer.addressDetails?.city || '',
        state: editingCustomer.addressDetails?.state || '',
        reference: editingCustomer.addressDetails?.reference || '',
      });
      setLegacyAddress(editingCustomer.address || '');
      setCreditLimit(
        editingCustomer.creditLimit && editingCustomer.creditLimit > 0
          ? String(editingCustomer.creditLimit)
          : ''
      );
      setCreditStatus(editingCustomer.creditStatus || 'aprovado');
      setNotes(editingCustomer.notes || '');
      return;
    }

    // Novo cliente: tenta restaurar rascunho se existir
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setName(parsed.name || '');
        setPhoneNumber(parsed.phoneNumber || '');
        setSecondaryPhone(parsed.secondaryPhone || '');
        setDocument(parsed.document || '');
        setRgOrIe(parsed.rgOrIe || '');
        setEmail(parsed.email || '');
        setBirthDate(parsed.birthDate || '');
        setOrigin(parsed.origin || 'Balcão');
        setWhatsappOptIn(parsed.whatsappOptIn !== false);
        setTags(parsed.tags || []);
        setAddr(parsed.addr || {});
        setLegacyAddress(parsed.legacyAddress || '');
        setCreditLimit(parsed.creditLimit || '');
        setCreditStatus(parsed.creditStatus || 'aprovado');
        setNotes(parsed.notes || '');
        return;
      }
    } catch {}

    setName('');
    setPhoneNumber('');
    setSecondaryPhone('');
    setDocument('');
    setRgOrIe('');
    setEmail('');
    setBirthDate('');
    setOrigin('Balcão');
    setWhatsappOptIn(true);
    setTags([]);
    setAddr({ cep: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '', reference: '' });
    setLegacyAddress('');
    setCreditLimit('');
    setCreditStatus('aprovado');
    setNotes('');
  }, [isOpen, editingCustomer]);

  useEffect(() => {
    if (!isOpen || editingCustomer) return;
    if (name || phoneNumber || document || addr.street || notes) {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            name,
            phoneNumber,
            secondaryPhone,
            document,
            rgOrIe,
            email,
            birthDate,
            origin,
            whatsappOptIn,
            tags,
            addr,
            legacyAddress,
            creditLimit,
            creditStatus,
            notes,
          })
        );
      } catch {}
    }
  }, [
    isOpen,
    editingCustomer,
    name,
    phoneNumber,
    secondaryPhone,
    document,
    rgOrIe,
    email,
    birthDate,
    origin,
    whatsappOptIn,
    tags,
    addr,
    legacyAddress,
    creditLimit,
    creditStatus,
    notes,
  ]);

  if (!isOpen) return null;

  const docDigits = digitsOnly(document);
  const docValidation = isValidCpfCnpj(document);

  const handleLookupCep = async (cepOverride?: string) => {
    const targetCep = cepOverride ?? addr.cep ?? '';
    if (digitsOnly(targetCep).length !== 8) {
      setCepFeedback('Informe os 8 dígitos do CEP.');
      return;
    }
    setCepLoading(true);
    setCepFeedback(null);
    const res = await fetchAddressByCep(targetCep);
    setCepLoading(false);
    if (res.ok) {
      setAddr((prev) => ({
        ...prev,
        street: res.street || prev.street,
        neighborhood: res.neighborhood || prev.neighborhood,
        city: res.city || prev.city,
        state: res.state || prev.state,
      }));
      setCepFeedback('Endereço preenchido via CEP.');
    } else {
      setCepFeedback(res.error || 'CEP não encontrado.');
    }
  };

  const toggleTag = (tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleAddCustomTag = () => {
    const clean = customTag.trim();
    if (!clean) return;
    if (!tags.includes(clean)) setTags((prev) => [...prev, clean]);
    setCustomTag('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      alert('Por favor, informe o nome do cliente.');
      return;
    }

    setIsSaving(true);
    try {
      const cleanAddr: CustomerAddressDetails = {
        cep: formatCep(addr.cep),
        street: (addr.street || '').trim(),
        number: (addr.number || '').trim(),
        complement: (addr.complement || '').trim(),
        neighborhood: (addr.neighborhood || '').trim(),
        city: (addr.city || '').trim(),
        state: (addr.state || '').trim().toUpperCase(),
        reference: (addr.reference || '').trim(),
      };
      const fullAddress = formatStructuredAddress(cleanAddr, legacyAddress);
      const parsedLimit = parseFloat(String(creditLimit).replace(',', '.'));

      const payload: Customer = editingCustomer
        ? {
            ...editingCustomer,
            name: name.trim(),
            phoneNumber: phoneNumber.trim(),
            secondaryPhone: secondaryPhone.trim(),
            document: document.trim(),
            rgOrIe: rgOrIe.trim(),
            email: email.trim(),
            birthDate: birthDate.trim(),
            origin,
            whatsappOptIn,
            tags,
            addressDetails: cleanAddr,
            address: fullAddress,
            creditLimit: !Number.isNaN(parsedLimit) && parsedLimit >= 0 ? parsedLimit : 0,
            creditStatus,
            notes: notes.trim(),
            updatedAt: new Date().toISOString(),
          }
        : {
            id: 'C_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7).toUpperCase(),
            tenantId,
            name: name.trim(),
            phoneNumber: phoneNumber.trim(),
            secondaryPhone: secondaryPhone.trim(),
            document: document.trim(),
            rgOrIe: rgOrIe.trim(),
            email: email.trim(),
            birthDate: birthDate.trim(),
            origin,
            whatsappOptIn,
            tags,
            addressDetails: cleanAddr,
            address: fullAddress,
            creditLimit: !Number.isNaN(parsedLimit) && parsedLimit >= 0 ? parsedLimit : 0,
            creditStatus,
            creditLedger: [],
            notes: notes.trim(),
            notesHistory: [],
            createdAt: new Date().toISOString(),
          };

      await onSave(payload);
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-2xl rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[94vh] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-semibold text-slate-900">
              {editingCustomer ? 'Editar Cliente' : 'Cadastrar Novo Cliente'}
            </h3>
            <p className="text-xs text-slate-500">
              Dados completos de contato, endereço com busca por CEP e perfil de crédito
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!editingCustomer) {
                try {
                  localStorage.removeItem(DRAFT_KEY);
                } catch {}
              }
              onClose();
            }}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            aria-label="Fechar"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-6">
          {/* Identificação & Contato */}
          <section className="space-y-3">
            <h4 className="text-xs font-semibold text-slate-700 pb-2 border-b border-slate-100">
              01. Identificação e Contato
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nome Completo / Razão Social *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Maria Clara Oliveira"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Telefone / WhatsApp *
                </label>
                <input
                  type="text"
                  required
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(formatPhoneBR(e.target.value))}
                  placeholder="(00) 00000-0000"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 tabular-nums focus:bg-white focus:border-blue-500 outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Telefone Secundário / Recado
                </label>
                <input
                  type="text"
                  value={secondaryPhone}
                  onChange={(e) => setSecondaryPhone(formatPhoneBR(e.target.value))}
                  placeholder="(00) 00000-0000"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 tabular-nums focus:bg-white focus:border-blue-500 outline-none transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-600">CPF ou CNPJ</label>
                  {docDigits.length >= 11 && (
                    <span
                      className={`text-[11px] font-medium flex items-center gap-1 ${
                        docValidation.valid ? 'text-emerald-600' : 'text-red-600'
                      }`}
                    >
                      {docValidation.valid ? (
                        <>
                          <CheckCircle2 size={12} /> {docValidation.type} válido
                        </>
                      ) : (
                        <>
                          <AlertCircle size={12} /> Dígito inválido
                        </>
                      )}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={document}
                  onChange={(e) => setDocument(formatCpfCnpj(e.target.value))}
                  placeholder="000.000.000-00"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 tabular-nums focus:bg-white focus:border-blue-500 outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  RG / Inscrição Estadual
                </label>
                <input
                  type="text"
                  value={rgOrIe}
                  onChange={(e) => setRgOrIe(e.target.value)}
                  placeholder="Opcional"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">E-mail</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="cliente@email.com"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none transition-colors"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Nascimento</label>
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 tabular-nums focus:bg-white focus:border-blue-500 outline-none transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Origem</label>
                  <select
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none transition-colors"
                  >
                    {ORIGIN_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* Endereço Estruturado */}
          <section className="space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h4 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <MapPin size={14} className="text-slate-400" />
                02. Endereço Completo
              </h4>
              {cepFeedback && (
                <span className="text-[11px] font-medium text-blue-600">{cepFeedback}</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">CEP</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={addr.cep || ''}
                    onChange={(e) => {
                      const formatted = formatCep(e.target.value);
                      setAddr((prev) => ({ ...prev, cep: formatted }));
                      if (digitsOnly(formatted).length === 8) {
                        handleLookupCep(formatted);
                      }
                    }}
                    placeholder="00000-000"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleLookupCep()}
                    disabled={cepLoading}
                    className="px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium transition-colors shrink-0 flex items-center justify-center"
                    title="Buscar endereço pelo CEP"
                  >
                    {cepLoading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                  </button>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-600 mb-1">Logradouro / Rua</label>
                <input
                  type="text"
                  value={addr.street || ''}
                  onChange={(e) => setAddr((prev) => ({ ...prev, street: e.target.value }))}
                  placeholder="Rua, Avenida..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-600 mb-1">Número</label>
                <input
                  type="text"
                  value={addr.number || ''}
                  onChange={(e) => setAddr((prev) => ({ ...prev, number: e.target.value }))}
                  placeholder="123"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Bairro</label>
                <input
                  type="text"
                  value={addr.neighborhood || ''}
                  onChange={(e) => setAddr((prev) => ({ ...prev, neighborhood: e.target.value }))}
                  placeholder="Centro"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Cidade</label>
                <input
                  type="text"
                  value={addr.city || ''}
                  onChange={(e) => setAddr((prev) => ({ ...prev, city: e.target.value }))}
                  placeholder="Cidade"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                />
              </div>

              <div className="sm:col-span-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">UF</label>
                  <select
                    value={addr.state || ''}
                    onChange={(e) => setAddr((prev) => ({ ...prev, state: e.target.value }))}
                    className="w-full px-2.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                  >
                    <option value="">--</option>
                    {UF_LIST.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Compl.</label>
                  <input
                    type="text"
                    value={addr.complement || ''}
                    onChange={(e) => setAddr((prev) => ({ ...prev, complement: e.target.value }))}
                    placeholder="Ap 12"
                    className="w-full px-2.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {!addr.street && legacyAddress && (
                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Endereço Registrado Anteriormente
                  </label>
                  <input
                    type="text"
                    value={legacyAddress}
                    onChange={(e) => setLegacyAddress(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
              )}
            </div>
          </section>

          {/* Crédito na Loja & Segmentação */}
          <section className="space-y-3">
            <h4 className="text-xs font-semibold text-slate-700 pb-2 border-b border-slate-100">
              03. Crediário da Loja e Segmentação
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Limite de Crédito na Loja (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  placeholder="0,00 (sem limite aprovado)"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 tabular-nums focus:bg-white focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Situação de Crédito na Loja
                </label>
                <select
                  value={creditStatus}
                  onChange={(e) => setCreditStatus(e.target.value as CustomerCreditStatus)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                >
                  <option value="aprovado">Aprovado (Liberado)</option>
                  <option value="atencao">Em Atenção (Solicitar entrada)</option>
                  <option value="restrito">Restrito (Análise obrigatória)</option>
                  <option value="bloqueado">Bloqueado (Somente à vista)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5 flex items-center gap-1.5">
                <Tag size={13} className="text-slate-400" />
                Etiquetas / Perfil
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {PRESET_TAGS.map((tag) => {
                  const active = tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
                {tags
                  .filter((t) => !PRESET_TAGS.includes(t))
                  .map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>{tag}</span>
                      <X size={12} />
                    </button>
                  ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customTag}
                  onChange={(e) => setCustomTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomTag();
                    }
                  }}
                  placeholder="Adicionar etiqueta personalizada..."
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTag}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus size={14} /> Incluir
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={whatsappOptIn}
                onChange={(e) => setWhatsappOptIn(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-xs text-slate-600">
                Cliente autoriza envio de avisos de O.S., cobranças e promoções via WhatsApp
              </span>
            </label>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Observações</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Preferências, referências comerciais ou anotações importantes..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:border-blue-500 outline-none resize-none"
              />
            </div>
          </section>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors min-h-[42px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-sm active:scale-[0.99] transition-all disabled:opacity-50 min-h-[42px]"
            >
              {isSaving ? 'Salvando...' : editingCustomer ? 'Salvar Alterações' : 'Cadastrar Cliente'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
