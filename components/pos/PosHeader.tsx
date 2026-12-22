import React, { useMemo } from 'react';
import { ShoppingCart, History, User as UserIcon, Camera, ImageIcon, Trash2, Loader2, Maximize2, Minimize2, Lightbulb, Crown, Pill, Keyboard, Printer } from 'lucide-react';
import { AppSettings, User } from '../../types';

interface PosHeaderProps {
  cartLength: number;
  totalVolumes: number;
  formattedPosDate: string;
  currentUser: User | null;
  selectedSellerId: string;
  setSelectedSellerId: (id: string) => void;
  teamEmployees: any[];
  settings: AppSettings;
  isFiscalModeActive: boolean;
  onOpenHistory: () => void;
  isCompressingBanner: boolean;
  bannerInputRef: React.RefObject<HTMLInputElement | null>;
  onBannerUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onInitiateRemoveBanner: () => void;
  onFocusSearch: () => void;
  onClearCart: () => void;
  onOpenCheckout: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  terminalNumber?: number;
  terminalName?: string;
  totalActiveTerminals?: number;
  onOpenTerminalsModal?: () => void;
  onSwitchUserRequest?: (user: User) => void;
  onOpenShortcutsHelp?: () => void;
  printerConnected?: boolean;
  onOpenPrinterModal?: () => void;
}

export const PosHeader: React.FC<PosHeaderProps> = ({
  cartLength,
  totalVolumes,
  formattedPosDate,
  currentUser,
  selectedSellerId,
  setSelectedSellerId,
  teamEmployees,
  settings,
  isFiscalModeActive,
  onOpenHistory,
  isCompressingBanner,
  bannerInputRef,
  onBannerUpload,
  onInitiateRemoveBanner,
  onFocusSearch,
  onClearCart,
  onOpenCheckout,
  isFullscreen,
  onToggleFullscreen,
  theme = 'dark',
  onToggleTheme,
  terminalNumber = 1,
  terminalName = 'PDV 01',
  totalActiveTerminals = 1,
  onOpenTerminalsModal,
  onSwitchUserRequest,
  onOpenShortcutsHelp,
  printerConnected = false,
  onOpenPrinterModal
}) => {
  const isServing = cartLength > 0;
  const isDark = theme === 'dark';

  // Lista de Administradores e Colaboradores para troca direta ou com senha
  const { adminOptions, collaboratorOptions } = useMemo(() => {
    const admins: User[] = [];
    const collabs: User[] = [];
    const seenIds = new Set<string>();

    // 1. Administrador (de settings.users ou currentUser)
    const adminFromSettings = settings?.users?.find(u => u.role === 'admin');
    if (adminFromSettings) {
      admins.push(adminFromSettings);
      seenIds.add(adminFromSettings.id);
    } else if (currentUser?.role === 'admin') {
      admins.push(currentUser);
      seenIds.add(currentUser.id);
    } else {
      admins.push({
        id: 'admin_master',
        name: 'Administrador (Loja)',
        role: 'admin',
        photo: null
      });
      seenIds.add('admin_master');
    }

    // 2. Colaboradores de settings.users
    (settings?.users || []).forEach(u => {
      if (u.role !== 'admin' && !seenIds.has(u.id)) {
        collabs.push(u);
        seenIds.add(u.id);
      }
    });

    // 3. Colaboradores da equipe cadastrados (teamEmployees)
    (teamEmployees || []).forEach((emp: any) => {
      const empId = emp.userId || emp.id;
      if (!seenIds.has(empId) && !seenIds.has(emp.id)) {
        collabs.push({
          id: empId,
          name: emp.name,
          username: emp.email || emp.username || emp.name,
          role: emp.role === 'administrador' || emp.role === 'admin' ? 'admin' : 'colaborador',
          photo: emp.photoUrl || emp.photo || null,
          specialty: emp.specialty || (emp.role === 'tecnico' ? 'Técnico' : 'Vendedor')
        });
        seenIds.add(empId);
        if (emp.id) seenIds.add(emp.id);
      }
    });

    return { adminOptions: admins, collaboratorOptions: collabs };
  }, [settings?.users, teamEmployees, currentUser]);

  return (
    <header className={`${
      isDark 
        ? 'bg-slate-900 text-white border-slate-800 shadow-md' 
        : 'bg-white text-slate-800 border-slate-200/90 shadow-xs'
    } rounded-2xl p-2.5 sm:px-4 sm:py-2.5 border flex flex-col md:flex-row items-center justify-between gap-2.5 shrink-0 transition-colors`}>
      {/* Lado Esquerdo: Identificação do Terminal e Status */}
      <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-start">
        <div className="flex items-center gap-2.5">
          <button 
            type="button"
            onClick={onOpenTerminalsModal}
            className={`w-9 h-9 rounded-xl flex items-center justify-center font-black cursor-pointer active:scale-95 transition-all ${
              settings.businessSegment === 'farmacia'
                ? isDark
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30 shadow-inner hover:bg-teal-500/30'
                  : 'bg-teal-50 text-teal-700 border border-teal-200 shadow-xs hover:bg-teal-100'
                : isDark 
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-inner hover:bg-emerald-500/30' 
                : 'bg-emerald-50 text-emerald-600 border border-emerald-200 shadow-xs hover:bg-emerald-100'
            }`}
            title="Ver e gerenciar computadores/terminais conectados"
          >
            {settings.businessSegment === 'farmacia' ? <Pill size={18} /> : <ShoppingCart size={18} />}
          </button>
          <div 
            onClick={onOpenTerminalsModal} 
            className="cursor-pointer group select-none"
            title="Clique para ver os computadores conectados ou trocar o número do caixa"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[11px] font-black tracking-wider uppercase group-hover:underline flex items-center gap-1 ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
                {terminalName} · Caixa {String(terminalNumber).padStart(2, '0')}
                <span className="text-[9px] opacity-60">▾</span>
              </span>
              <span className={`text-[8px] font-black px-1.5 py-0.2 rounded uppercase border ${
                isDark ? 'bg-blue-500/20 text-blue-300 border-blue-500/30' : 'bg-blue-50 text-blue-700 border-blue-200'
              }`}>
                {totalActiveTerminals} {totalActiveTerminals === 1 ? 'Terminal Ativo' : 'Terminais Ativos'}
              </span>
              {isFiscalModeActive && (
                <span className={`text-[8px] font-bold px-1.5 py-0.2 rounded uppercase border ${
                  isDark ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' : 'bg-purple-50 text-purple-700 border-purple-200'
                }`}>
                  NFC-e Ativa
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className={`w-2 h-2 rounded-full ${isServing ? (isDark ? 'bg-amber-400' : 'bg-amber-500') + ' animate-ping' : (isDark ? 'bg-emerald-400' : 'bg-emerald-500') + ' animate-pulse'}`} />
              <span className={`text-[10px] font-bold uppercase tracking-wider ${
                isServing ? (isDark ? 'text-amber-300' : 'text-amber-700') : (isDark ? 'text-emerald-400' : 'text-emerald-700')
              }`}>
                {isServing ? `Em Atendimento · ${totalVolumes} vol` : 'Caixa Livre · Aguardando'}
              </span>
            </div>
          </div>
        </div>

        {/* Relógio Digital no Mobile */}
        <div className={`md:hidden font-mono text-[10px] px-2 py-1 rounded-lg border tabular-nums font-semibold ${
          isDark ? 'bg-slate-950/80 border-slate-800 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
        }`}>
          {formattedPosDate}
        </div>
      </div>

      {/* Centro: Relógio de Caixa */}
      <div className="hidden md:flex items-center gap-4">
        {/* Relógio Digital Desktop */}
        <div className={`font-mono text-xs px-3 py-1.5 rounded-xl border tabular-nums font-semibold tracking-wide flex items-center gap-2 ${
          isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
        }`}>
          <span className={`w-1.5 h-1.5 rounded-full ${isDark ? 'bg-emerald-400' : 'bg-emerald-500'} animate-pulse`} />
          <span>{formattedPosDate}</span>
        </div>
      </div>

      {/* Lado Direito: Atalhos do Teclado & Vendedor & Histórico & Alternador de Tema */}
      <div className="flex items-center gap-2 w-full md:w-auto justify-between md:justify-end">
        {/* Vendedor / Operador de Caixa com Troca de Usuário e Proteção por Senha */}
        <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs transition-colors ${
          isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}>
          {currentUser?.role === 'admin' ? (
            <Crown size={13} className="text-amber-400 shrink-0" />
          ) : (
            <UserIcon size={13} className={`${isDark ? 'text-blue-400' : 'text-blue-600'} shrink-0`} />
          )}
          <select
            value={currentUser?.id || selectedSellerId || ''}
            onChange={(e) => {
              const targetId = e.target.value;
              const allUsers = [...adminOptions, ...collaboratorOptions];
              const targetUser = allUsers.find(u => u.id === targetId || (u as any).userId === targetId);
              if (targetUser && onSwitchUserRequest) {
                onSwitchUserRequest(targetUser);
              } else {
                setSelectedSellerId(targetId);
              }
            }}
            className={`bg-transparent text-[10px] font-bold outline-none cursor-pointer max-w-[140px] truncate ${
              isDark ? 'text-slate-200' : 'text-slate-800'
            }`}
            title="Clique para alternar operador ou logar como outro usuário"
          >
            {/* Administrador */}
            <optgroup label="Administrador" className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-white text-slate-700'}>
              {adminOptions.map(adm => (
                <option 
                  key={adm.id} 
                  value={adm.id} 
                  className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-800'}
                >
                  👑 {adm.name} {adm.id === currentUser?.id ? '(Atual)' : ''}
                </option>
              ))}
            </optgroup>

            {/* Vendedores e Colaboradores */}
            {collaboratorOptions.length > 0 && (
              <optgroup label="Vendedores e Colaboradores" className={isDark ? 'bg-slate-900 text-slate-300' : 'bg-white text-slate-700'}>
                {collaboratorOptions.map(colab => (
                  <option 
                    key={colab.id} 
                    value={colab.id} 
                    className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-800'}
                  >
                    👤 {colab.name} {colab.id === currentUser?.id ? '(Atual)' : ''}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        {/* Atalhos Rápidos Visíveis */}
        <div className={`hidden lg:flex items-center gap-1 text-[9px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {onOpenShortcutsHelp && (
            <button
              type="button"
              onClick={onOpenShortcutsHelp}
              className={`px-1.5 py-1 rounded font-bold transition-colors flex items-center gap-1 border cursor-pointer ${
                isDark ? 'bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border-blue-500/30' : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
              }`}
              title="Ver todos os atalhos de teclado (F1)"
            >
              <Keyboard size={11} />
              <span>F1 Teclado</span>
            </button>
          )}
          <button type="button" onClick={onFocusSearch} className={`px-1.5 py-1 rounded font-bold transition-colors cursor-pointer ${
            isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
          }`} title="Focar busca ou leitor (F2)">
            F2 Buscar
          </button>
          <button type="button" onClick={onClearCart} disabled={cartLength === 0} className={`px-1.5 py-1 rounded font-bold transition-colors disabled:opacity-40 cursor-pointer ${
            isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
          }`} title="Cancelar cupom e limpar itens (F4)">
            F4 Limpar
          </button>
          <button type="button" onClick={onOpenCheckout} disabled={cartLength === 0} className={`px-1.5 py-1 rounded font-bold transition-colors border disabled:opacity-40 cursor-pointer ${
            isDark ? 'bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border-emerald-800' : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border-emerald-300'
          }`} title="Finalizar venda / pagamento (F10)">
            F10 Receber
          </button>
        </div>

        {/* ÍCONE DE LÂMPADA: ALTERNA ENTRE TEMA ESCURO E CLARO */}
        {onToggleTheme && (
          <button 
            type="button"
            onClick={onToggleTheme} 
            className={`px-2 py-2 rounded-xl transition-all shadow-xs flex items-center justify-center gap-1 border cursor-pointer active:scale-90 ${
              isDark 
                ? 'text-amber-400 bg-slate-800 hover:bg-slate-700 border-slate-700/80 hover:text-amber-300' 
                : 'text-amber-600 bg-slate-100 hover:bg-slate-200 border-slate-200 hover:text-amber-700'
            }`}
            title={isDark ? "Mudar para Modo Claro (F9)" : "Mudar para Modo Escuro (F9)"}
          >
            <Lightbulb size={15} className={isDark ? 'fill-amber-400/20' : 'fill-amber-500'} />
            <kbd className={`hidden xl:inline text-[8px] font-mono px-1 py-0.2 rounded ${
              isDark ? 'bg-slate-900 text-amber-300 border border-slate-700' : 'bg-white text-slate-600 border border-slate-300'
            }`}>F9</kbd>
          </button>
        )}

        {/* Botão da Impressora Térmica 58mm */}
        {onOpenPrinterModal && (
          <button
            type="button"
            onClick={onOpenPrinterModal}
            className={`p-2 rounded-xl transition-all shadow-xs flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
              printerConnected
                ? isDark
                  ? 'text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/30'
                  : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                : isDark
                ? 'text-slate-300 bg-slate-800 hover:bg-slate-700 border-slate-700/80'
                : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-200'
            }`}
            title={printerConnected ? 'Impressora térmica conectada' : 'Conectar impressora térmica 58mm'}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${printerConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
            <Printer size={15} />
            <span className="hidden xl:inline">{printerConnected ? '58mm OK' : 'Impressora'}</span>
          </button>
        )}

        {/* Botão de Histórico */}
        <button 
          type="button"
          onClick={onOpenHistory} 
          className={`p-2 rounded-xl transition-all shadow-xs flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
            isDark 
              ? 'text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white border-slate-700/80' 
              : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-200'
          }`}
          title="Histórico de Vendas (F7)"
        >
          <History size={15} />
          <span className="hidden sm:inline">Histórico</span>
          <kbd className={`hidden xl:inline text-[8px] font-mono px-1 py-0.2 rounded ${
            isDark ? 'bg-slate-900 text-slate-300 border border-slate-700' : 'bg-white text-slate-600 border border-slate-300'
          }`}>F7</kbd>
        </button>

        {/* Botão de Tela Cheia (F11 / Monitor Completo) */}
        {onToggleFullscreen && (
          <button 
            type="button"
            onClick={onToggleFullscreen} 
            className={`p-2 rounded-xl transition-all shadow-xs flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
              isFullscreen 
                ? 'bg-blue-600 text-white border-blue-500 hover:bg-blue-700' 
                : isDark 
                ? 'text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white border-slate-700/80'
                : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-200'
            }`}
            title={isFullscreen ? "Sair da Tela Cheia (F11 / Esc)" : "Tela Cheia Total (F11)"}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            <span className="hidden lg:inline">{isFullscreen ? 'Sair Cheia' : 'Tela Cheia'}</span>
            <kbd className={`hidden xl:inline text-[8px] font-mono px-1 py-0.2 rounded ${
              isFullscreen
                ? 'bg-blue-700 text-white border border-blue-400'
                : isDark ? 'bg-slate-900 text-slate-300 border border-slate-700' : 'bg-white text-slate-600 border border-slate-300'
            }`}>F11</kbd>
          </button>
        )}
      </div>
    </header>
  );
};
