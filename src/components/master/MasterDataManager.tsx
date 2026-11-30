import React, { useState, useEffect } from 'react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../common/Modal';
import { PageHeader } from '../common/PageHeader';
import { Carousel } from '../common/Carousel';
import { formatINR } from '../../utils/calculations';
import { convertToCSV, downloadFile } from '../../utils/exportUtils';
import {
  PlusCircle,
  Truck,
  Fish,
  Grid,
  Scale,
  Building,
  CreditCard,
  Layers,
  Pencil,
  Trash2,
  Inbox,
  FileSpreadsheet,
  Hash,
  Download
} from 'lucide-react';
import { Supplier, Species, Grade, Size, Count, PurchaseLocation, BankAccount, ExpenseType } from '../../types';
import { SpeciesHeadManager } from '../sales/SpeciesHeadManager';

type MasterTab = 'suppliers' | 'species' | 'species-heads' | 'grades' | 'sizes' | 'counts' | 'locations' | 'accounts' | 'expenses';

export interface MasterDataManagerProps {
  onNavigate?: (tab: any) => void;
  initialTab?: MasterTab;
}

export const MasterDataManager: React.FC<MasterDataManagerProps> = ({ onNavigate, initialTab = 'suppliers' }) => {
  const {
    suppliers,
    purchaseSpecies,
    speciesHeads,
    grades,
    sizes,
    counts,
    locations,
    bankAccounts,
    expenseTypes,
    addSupplier,
    updateSupplier,
    deleteSupplier,
    toggleSupplierActive,
    addPurchaseSpecies,
    updatePurchaseSpecies,
    deletePurchaseSpecies,
    togglePurchaseSpeciesActive,
    addGrade,
    updateGrade,
    deleteGrade,
    toggleGradeActive,
    addSize,
    updateSize,
    deleteSize,
    addCount,
    updateCount,
    deleteCount,
    addLocation,
    updateLocation,
    deleteLocation,
    toggleLocationActive,
    addBankAccount,
    updateBankAccount,
    deleteBankAccount,
    addExpenseType,
    updateExpenseType,
    deleteExpenseType,
    toggleExpenseTypeActive,
    purgePurchaseModuleData
  } = useData();

  const [activeTab, setActiveTab] = useState<MasterTab>(initialTab);
  const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'table'>('cards');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPurgeModalOpen, setIsPurgeModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: string; id: string; name: string } | null>(null);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const { showToast } = useToast();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);

  useEffect(() => {
    setSelectedIds([]);
  }, [activeTab]);

  const currentTabItems: Array<{ id: string }> = React.useMemo(() => {
    switch (activeTab) {
      case 'suppliers': return suppliers;
      case 'species': return purchaseSpecies;
      case 'grades': return grades;
      case 'sizes': return sizes;
      case 'counts': return counts;
      case 'locations': return locations;
      case 'accounts': return bankAccounts;
      case 'expenses': return expenseTypes;
      default: return [];
    }
  }, [activeTab, suppliers, purchaseSpecies, grades, sizes, counts, locations, bankAccounts, expenseTypes]);

  const allCurrentSelected =
    currentTabItems.length > 0 &&
    currentTabItems.every((item) => selectedIds.includes(item.id));
  const someCurrentSelected =
    currentTabItems.some((item) => selectedIds.includes(item.id)) && !allCurrentSelected;

  const handleToggleSelectAll = () => {
    if (allCurrentSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(currentTabItems.map((item) => item.id));
    }
  };

  const handleToggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkConfirmDelete = () => {
    let count = 0;
    for (const id of selectedIds) {
      if (activeTab === 'suppliers') deleteSupplier(id);
      else if (activeTab === 'species') deletePurchaseSpecies(id);
      else if (activeTab === 'grades') deleteGrade(id);
      else if (activeTab === 'sizes') deleteSize(id);
      else if (activeTab === 'counts') deleteCount(id);
      else if (activeTab === 'locations') deleteLocation(id);
      else if (activeTab === 'accounts') deleteBankAccount(id);
      else if (activeTab === 'expenses') deleteExpenseType(id);
      count++;
    }
    showToast(`Deleted ${count} ${activeTab} records.`, 'success');
    setIsBulkDeleteModalOpen(false);
    setSelectedIds([]);
  };

  const hasStatusToggle = ['suppliers', 'species', 'grades', 'locations', 'expenses'].includes(activeTab);

  const handleBulkToggleActive = () => {
    let count = 0;
    for (const id of selectedIds) {
      if (activeTab === 'suppliers') toggleSupplierActive(id);
      else if (activeTab === 'species') togglePurchaseSpeciesActive(id);
      else if (activeTab === 'grades') toggleGradeActive(id);
      else if (activeTab === 'locations') toggleLocationActive(id);
      else if (activeTab === 'expenses') toggleExpenseTypeActive(id);
      count++;
    }
    showToast(`Updated status for ${count} records.`, 'success');
    setSelectedIds([]);
  };

  const handleBulkExportCSV = () => {
    if (selectedIds.length === 0) return;
    if (activeTab === 'suppliers') {
      const selected = suppliers.filter((s) => selectedIds.includes(s.id));
      const csv = convertToCSV(
        selected.map((s) => ({
          Code: s.code,
          Name: s.name,
          Type: s.type,
          Contact: s.contactPerson,
          Phone: s.phone,
          Email: s.email,
          Address: s.address,
          Active: s.active ? 'Yes' : 'No'
        })),
        [
          { key: 'Code', label: 'Supplier Code' },
          { key: 'Name', label: 'Supplier Name' },
          { key: 'Type', label: 'Type' },
          { key: 'Contact', label: 'Contact Person' },
          { key: 'Phone', label: 'Phone' },
          { key: 'Email', label: 'Email' },
          { key: 'Address', label: 'Address' },
          { key: 'Active', label: 'Active' }
        ]
      );
      downloadFile(csv, `Suppliers_Selected_${new Date().toISOString().split('T')[0]}.csv`);
    } else if (activeTab === 'species') {
      const selected = purchaseSpecies.filter((sp) => selectedIds.includes(sp.id));
      const csv = convertToCSV(
        selected.map((sp) => ({
          Code: sp.code,
          Name: sp.name,
          ScientificName: sp.scientificName,
          Category: sp.category,
          Form: sp.productForm || '',
          Processing: sp.processingType || '',
          HSCode: sp.hsCode || '',
          Active: sp.active ? 'Yes' : 'No'
        })),
        [
          { key: 'Code', label: 'Species Code' },
          { key: 'Name', label: 'Species Name' },
          { key: 'ScientificName', label: 'Scientific Name' },
          { key: 'Category', label: 'Category' },
          { key: 'Form', label: 'Product Form' },
          { key: 'Processing', label: 'Processing Type' },
          { key: 'HSCode', label: 'HSN Code' },
          { key: 'Active', label: 'Active' }
        ]
      );
      downloadFile(csv, `Purchase_Species_Selected_${new Date().toISOString().split('T')[0]}.csv`);
    } else if (activeTab === 'expenses') {
      const selected = expenseTypes.filter((e) => selectedIds.includes(e.id));
      const csv = convertToCSV(
        selected.map((e) => ({
          Code: e.code,
          Name: e.name,
          Category: e.category,
          Active: e.active ? 'Yes' : 'No'
        })),
        [
          { key: 'Code', label: 'Expense Code' },
          { key: 'Name', label: 'Expense Name' },
          { key: 'Category', label: 'Category' },
          { key: 'Active', label: 'Active' }
        ]
      );
      downloadFile(csv, `Expenses_Selected_${new Date().toISOString().split('T')[0]}.csv`);
    } else {
      const currentList: any[] =
        activeTab === 'grades' ? grades :
        activeTab === 'sizes' ? sizes :
        activeTab === 'counts' ? counts :
        activeTab === 'locations' ? locations : bankAccounts;
      const selected = currentList.filter((item) => selectedIds.includes(item.id));
      const csv = convertToCSV(
        selected.map((item) => ({
          Code: item.code || '',
          Name: item.name || '',
          Description: item.description || ''
        })),
        [
          { key: 'Code', label: 'Code' },
          { key: 'Name', label: 'Name' },
          { key: 'Description', label: 'Description' }
        ]
      );
      downloadFile(csv, `${activeTab}_Selected_${new Date().toISOString().split('T')[0]}.csv`);
    }
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'supplier') deleteSupplier(deleteTarget.id);
    else if (deleteTarget.type === 'species') deletePurchaseSpecies(deleteTarget.id);
    else if (deleteTarget.type === 'grade') deleteGrade(deleteTarget.id);
    else if (deleteTarget.type === 'size') deleteSize(deleteTarget.id);
    else if (deleteTarget.type === 'count') deleteCount(deleteTarget.id);
    else if (deleteTarget.type === 'location') deleteLocation(deleteTarget.id);
    else if (deleteTarget.type === 'account') deleteBankAccount(deleteTarget.id);
    else if (deleteTarget.type === 'expense') deleteExpenseType(deleteTarget.id);
    setDeleteTarget(null);
  };

  // Supplier form state
  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [supType, setSupType] = useState<'boat_owner' | 'auctioneer_agent' | 'trader' | 'farm' | 'other'>('boat_owner');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supDistrict, setSupDistrict] = useState('');
  const [supState, setSupState] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supPan, setSupPan] = useState('');
  const [supBank, setSupBank] = useState('');
  const [supAcc, setSupAcc] = useState('');
  const [supIfsc, setSupIfsc] = useState('');
  const [supTerms, setSupTerms] = useState('');
  const [supCreditDays, setSupCreditDays] = useState('');
  const [supOpeningBal, setSupOpeningBal] = useState('0');

  // Species form state
  const [spCode, setSpCode] = useState('');
  const [spName, setSpName] = useState('');
  const [spScientific, setSpScientific] = useState('');
  const [spCategory, setSpCategory] = useState('Shrimp / Prawns');
  const [spProductForm, setSpProductForm] = useState('Headless Shell-On (HLSO)');
  const [spProcessingType, setSpProcessingType] = useState('Block Frozen');
  const [spHsCode, setSpHsCode] = useState('');
  const [spSpeciesHeadId, setSpSpeciesHeadId] = useState('');

  // Grade form state
  const [grdCode, setGrdCode] = useState('');
  const [grdName, setGrdName] = useState('');
  const [grdDesc, setGrdDesc] = useState('');

  // Size form state
  const [szCode, setSzCode] = useState('');
  const [szName, setSzName] = useState('');
  const [szDesc, setSzDesc] = useState('');

  // Count form state
  const [cntCode, setCntCode] = useState('');
  const [cntName, setCntName] = useState('');
  const [cntDesc, setCntDesc] = useState('');

  // Location form state
  const [locCode, setLocCode] = useState('');
  const [locName, setLocName] = useState('');
  const [locDistrict, setLocDistrict] = useState('');
  const [locState, setLocState] = useState('');
  const [locWharf, setLocWharf] = useState('');

  // Account form state
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accBank, setAccBank] = useState('');
  const [accType, setAccType] = useState<'Current' | 'Savings' | 'Cash Float'>('Current');
  const [accOpening, setAccOpening] = useState('0');

  // Expense Type form state
  const [expCode, setExpCode] = useState('');
  const [expName, setExpName] = useState('');
  const [expCat, setExpCat] = useState('Landing Expense');

  const tabs: { id: MasterTab; label: string; icon: any; count: number }[] = [
    { id: 'suppliers', label: 'Suppliers', icon: Truck, count: suppliers.length },
    { id: 'species', label: 'Species / Product', icon: Fish, count: purchaseSpecies.length },
    { id: 'species-heads', label: 'Species Heads', icon: Layers, count: speciesHeads.length },
    { id: 'grades', label: 'Grades', icon: Grid, count: grades.length },
    { id: 'sizes', label: 'Sizes', icon: Scale, count: sizes.length },
    { id: 'counts', label: 'Counts / Pcs', icon: Hash, count: counts.length },
    { id: 'locations', label: 'Harbour Locations', icon: Building, count: locations.length },
    { id: 'accounts', label: 'Bank / Cash Accounts', icon: CreditCard, count: bankAccounts.length },
    { id: 'expenses', label: 'Dynamic Expense Heads', icon: Layers, count: expenseTypes.length }
  ];

  const handleOpenAdd = () => {
    setEditingId(null);
    if (activeTab === 'suppliers') {
      setSupCode(`SUP-${String(suppliers.length + 1).padStart(3, '0')}`);
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      setSupAddress('');
      setSupDistrict('');
      setSupState('');
      setSupGstin('');
      setSupPan('');
      setSupBank('');
      setSupAcc('');
      setSupIfsc('');
      setSupTerms('');
      setSupCreditDays('');
      setSupOpeningBal('0');
    } else if (activeTab === 'species') {
      setSpCode(`SPE-${String(purchaseSpecies.length + 1).padStart(3, '0')}`);
      setSpName('');
      setSpScientific('');
      setSpCategory('Shrimp / Prawns');
      setSpProductForm('Headless Shell-On (HLSO)');
      setSpProcessingType('Block Frozen');
      setSpHsCode('');
      setSpSpeciesHeadId('');
    } else if (activeTab === 'grades') {
      setGrdCode(`GRD-${String(grades.length + 1).padStart(3, '0')}`);
      setGrdName('');
      setGrdDesc('');
    } else if (activeTab === 'sizes') {
      setSzCode(`SZ-${String(sizes.length + 1).padStart(3, '0')}`);
      setSzName('');
      setSzDesc('');
    } else if (activeTab === 'counts') {
      setCntCode(`CNT-${String(counts.length + 1).padStart(3, '0')}`);
      setCntName('');
      setCntDesc('');
    } else if (activeTab === 'locations') {
      setLocCode(`LOC-${String(locations.length + 1).padStart(3, '0')}`);
      setLocName('');
      setLocDistrict('');
      setLocState('');
      setLocWharf('');
    } else if (activeTab === 'accounts') {
      setAccCode(`ACC-${String(bankAccounts.length + 1).padStart(3, '0')}`);
      setAccName('');
      setAccBank('');
      setAccType('Current');
      setAccOpening('0');
    } else if (activeTab === 'expenses') {
      setExpCode(`EXP-${String(expenseTypes.length + 1).padStart(3, '0')}`);
      setExpName('');
      setExpCat('Direct Purchase Expense');
    }
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item: any) => {
    setEditingId(item.id);
    if (activeTab === 'suppliers') {
      const s = item as Supplier;
      setSupCode(s.code);
      setSupName(s.name);
      setSupType(s.type);
      setSupContact(s.contactPerson);
      setSupPhone(s.phone);
      setSupEmail(s.email);
      setSupAddress(s.address);
      setSupDistrict(s.district);
      setSupState(s.state);
      setSupGstin(s.gstin || '');
      setSupPan(s.pan || '');
      setSupBank(s.bankName);
      setSupAcc(s.bankAccount);
      setSupIfsc(s.bankIfsc);
      setSupTerms(s.paymentTerms || '');
      setSupCreditDays(s.creditDays !== undefined && s.creditDays !== null && s.creditDays > 0 ? String(s.creditDays) : '');
      setSupOpeningBal(String(s.openingBalance));
    } else if (activeTab === 'species') {
      const sp = item as Species;
      setSpCode(sp.code);
      setSpName(sp.name);
      setSpScientific(sp.scientificName);
      setSpCategory(sp.category);
      setSpProductForm(sp.productForm || 'Headless Shell-On (HLSO)');
      setSpProcessingType(sp.processingType || 'Block Frozen');
      setSpHsCode(sp.hsCode || '');
      setSpSpeciesHeadId(sp.speciesHeadId || '');
    } else if (activeTab === 'grades') {
      const g = item as Grade;
      setGrdCode(g.code);
      setGrdName(g.name);
      setGrdDesc(g.description);
    } else if (activeTab === 'sizes') {
      const sz = item as Size;
      setSzCode(sz.code);
      setSzName(sz.name);
      setSzDesc(sz.description || '');
    } else if (activeTab === 'counts') {
      const cnt = item as Count;
      setCntCode(cnt.code);
      setCntName(cnt.name);
      setCntDesc(cnt.description || '');
    } else if (activeTab === 'locations') {
      const l = item as PurchaseLocation;
      setLocCode(l.code);
      setLocName(l.name);
      setLocDistrict(l.district);
      setLocState(l.state);
      setLocWharf(l.harbourCentre);
    } else if (activeTab === 'accounts') {
      const a = item as BankAccount;
      setAccCode(a.code);
      setAccName(a.name);
      setAccBank(a.bank);
      setAccType(a.accountType);
      setAccOpening(String(a.openingBalance));
    } else if (activeTab === 'expenses') {
      const e = item as ExpenseType;
      setExpCode(e.code);
      setExpName(e.name);
      setExpCat(e.category);
    }
    setIsModalOpen(true);
  };

  const handleSaveEntity = (e: React.FormEvent) => {
    e.preventDefault();

    if (activeTab === 'suppliers') {
      const payload = {
        code: supCode,
        name: supName,
        type: supType,
        contactPerson: supContact,
        phone: supPhone,
        email: supEmail,
        address: supAddress,
        district: supDistrict,
        state: supState,
        gstin: supGstin || undefined,
        pan: supPan || undefined,
        bankName: supBank,
        bankAccount: supAcc,
        bankIfsc: supIfsc,
        paymentTerms: supTerms.trim() || (parseInt(supCreditDays, 10) > 0 ? `Net ${parseInt(supCreditDays, 10)} Days` : 'Immediate / Cash'),
        creditDays: parseInt(supCreditDays, 10) || 0,
        openingBalance: parseFloat(supOpeningBal) || 0,
        active: true
      };
      if (editingId) updateSupplier(editingId, payload);
      else addSupplier(payload);
    } else if (activeTab === 'species') {
      const matchedHead = speciesHeads.find((h) => h.id === spSpeciesHeadId);
      const payload = {
        code: spCode.trim(),
        name: spName.trim(),
        rawSpeciesName: spName.trim(),
        scientificName: spScientific.trim(),
        category: spCategory.trim(),
        productForm: spProductForm.trim(),
        processingType: spProcessingType.trim(),
        hsCode: spHsCode.trim(),
        speciesHeadId: spSpeciesHeadId || undefined,
        speciesHeadName: matchedHead ? matchedHead.name : undefined,
        active: true
      };
      if (editingId) updatePurchaseSpecies(editingId, payload);
      else addPurchaseSpecies(payload);
    } else if (activeTab === 'grades') {
      const payload = { code: grdCode, name: grdName, description: grdDesc, active: true };
      if (editingId) updateGrade(editingId, payload);
      else addGrade(payload);
    } else if (activeTab === 'sizes') {
      const payload = { code: szCode, name: szName, description: szDesc, active: true };
      if (editingId) updateSize(editingId, payload);
      else addSize(payload);
    } else if (activeTab === 'counts') {
      const payload = { code: cntCode, name: cntName, description: cntDesc, active: true };
      if (editingId) updateCount(editingId, payload);
      else addCount(payload);
    } else if (activeTab === 'locations') {
      const payload = { code: locCode, name: locName, district: locDistrict, state: locState, harbourCentre: locWharf, active: true };
      if (editingId) updateLocation(editingId, payload);
      else addLocation(payload);
    } else if (activeTab === 'accounts') {
      const payload = { code: accCode, name: accName, bank: accBank, accountType: accType, openingBalance: parseFloat(accOpening) || 0, active: true };
      if (editingId) updateBankAccount(editingId, payload);
      else addBankAccount(payload);
    } else if (activeTab === 'expenses') {
      const payload = { code: expCode, name: expName, category: expCat, active: true };
      if (editingId) updateExpenseType(editingId, payload);
      else addExpenseType(payload);
    }

    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 animate-fade-in">
      {/* Figma Header Block */}
      <PageHeader
        title="Procurement master reference data"
        subtitle="Customizable procurement master lists with referential integrity. Add, edit, or archive your suppliers, raw material species, grades, sizes, wharf locations, and accounts."
        breadcrumbs={['Procurement', 'Master Reference Data']}
        primaryAction={
          activeTab === 'species-heads'
            ? undefined
            : {
                label: `Add ${tabs.find((t) => t.id === activeTab)?.label.replace(/s$/, '')}`,
                onClick: handleOpenAdd,
                icon: PlusCircle
              }
        }
        secondaryActions={[
          ...(onNavigate
            ? [
                {
                  label: 'Import from Excel',
                  onClick: () => onNavigate('excel-import'),
                  icon: FileSpreadsheet
                }
              ]
            : []),
          {
            label: 'Purge Procurement Data',
            onClick: () => setIsPurgeModalOpen(true),
            icon: Trash2
          }
        ]}
      />

      {/* Pill Tab Switcher (Liquid Glass Surface) */}
      <div className="glass-surface-thin p-4 rounded-2xl border border-white/80 shadow-xs">
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold btn-secondary-liquid transition-all ${
                  isActive
                    ? 'bg-rose-700 text-white shadow-xs'
                    : 'glass-surface-thin text-ink-700 hover:bg-rose-50 border border-white/80'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-gray-200 text-ink-700'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Presentation Switcher */}
      <div className="sm:hidden flex items-center justify-between px-1">
        <span className="text-xs font-bold text-ink-600">Mobile Presentation</span>
        <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMobileViewMode('cards')}
            className={`px-3 py-1 rounded-lg transition ${
              mobileViewMode === 'cards' ? 'bg-white text-rose-700 shadow-2xs font-bold' : 'text-ink-600'
            }`}
          >
            Swipe Cards
          </button>
          <button
            type="button"
            onClick={() => setMobileViewMode('table')}
            className={`px-3 py-1 rounded-lg transition ${
              mobileViewMode === 'table' ? 'bg-white text-rose-700 shadow-2xs font-bold' : 'text-ink-600'
            }`}
          >
            Full Table
          </button>
        </div>
      </div>

      {/* MASTER DATA TABLES */}
      {activeTab === 'species-heads' ? (
        <SpeciesHeadManager
          mode="purchase"
          onNavigate={(tab) => {
            if (tab === 'species') setActiveTab('species');
            else if (onNavigate) onNavigate(tab);
          }}
        />
      ) : (
      <div className="bg-white rounded-2xl shadow-xs border border-gray-100 overflow-hidden">
        {/* MOBILE CAROUSEL FOR SUPPLIERS */}
        {activeTab === 'suppliers' && mobileViewMode === 'cards' && (
          <div className="sm:hidden p-4">
            <Carousel
              ariaLabel="Suppliers Record Cards"
              style="peeking"
              depthEffect="subtle"
              cardWidthClass="w-[85%]"
              showIndicators={true}
              showArrows={true}
              showCount={true}
              emptyStateMessage="No suppliers registered yet."
              viewAllLink={{
                label: 'View full table',
                onClick: () => setMobileViewMode('table'),
                showEndCard: true,
                endCardTitle: 'Suppliers Directory Table',
                endCardDescription: 'Switch to full table view with multi-selection and export.'
              }}
            >
              {suppliers.map((s) => (
                <div key={s.id} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs space-y-3 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                          {s.code}
                        </span>
                        <h4 className="font-bold text-ink-900 text-sm mt-1">{s.name}</h4>
                        <span className="text-[10px] text-ink-500 capitalize">{s.type.replace('_', ' ')}</span>
                      </div>
                      <button
                        onClick={() => toggleSupplierActive(s.id)}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition shrink-0 ${
                          s.active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-100 text-gray-500 border-gray-300'
                        }`}
                      >
                        {s.active ? 'Active' : 'Archived'}
                      </button>
                    </div>

                    <div className="pt-2 mt-2 border-t border-gray-100 space-y-1 text-xs">
                      {s.contactPerson && (
                        <div className="text-ink-600"><span className="text-ink-400 font-medium">Contact:</span> {s.contactPerson} ({s.phone})</div>
                      )}
                      <div className="text-ink-600"><span className="text-ink-400 font-medium">Credit:</span> {s.creditDays > 0 ? `${s.creditDays} Days` : 'Cash'}</div>
                      <div className="text-ink-600"><span className="text-ink-400 font-medium">Opening Bal:</span> {formatINR(s.openingBalance)}</div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
                    <span className="text-[10px] text-ink-400 font-mono truncate max-w-[130px]">{s.bankName || 'No bank'}</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenEdit(s)}
                        className="p-1.5 text-ink-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                        title="Edit Supplier"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setDeleteTarget({ type: 'supplier', id: s.id, name: s.name })}
                        className="p-1.5 text-rose-600 hover:text-rose-800 rounded-lg hover:bg-rose-50"
                        title="Delete Supplier"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </Carousel>
          </div>
        )}

        {/* SUPPLIERS TABLE */}
        {activeTab === 'suppliers' && (
          <div className={`${mobileViewMode === 'cards' ? 'hidden sm:block' : 'block'} overflow-x-auto`}>
            {suppliers.length === 0 ? (
              <div className="py-16 text-center text-ink-500 space-y-3">
                <Inbox className="w-10 h-10 mx-auto text-gray-300" />
                <p className="font-semibold text-sm text-ink-700">No suppliers registered yet</p>
                <p className="text-xs max-w-sm mx-auto">
                  Click the <strong>Add New Supplier</strong> button above to add your boat owners, auctioneers, or farms.
                </p>
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-[11px] font-bold text-ink-500 uppercase border-b border-gray-200">
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allCurrentSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someCurrentSelected;
                        }}
                        onChange={handleToggleSelectAll}
                        className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                        title={allCurrentSelected ? 'Deselect all' : 'Select all'}
                      />
                    </th>
                    <th className="py-2.5 px-3">Code</th>
                    <th className="py-2.5 px-3">Supplier Name</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Contact</th>
                    <th className="py-2.5 px-3">Credit Terms</th>
                    <th className="py-2.5 px-3 text-right">Opening Bal</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-medium">
                  {suppliers.map((s) => {
                    const isSelected = selectedIds.includes(s.id);
                    return (
                      <tr
                        key={s.id}
                        className={`hover:bg-rose-50/30 transition-colors ${
                          isSelected ? 'bg-rose-50/70 font-medium' : ''
                        }`}
                      >
                        <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(s.id)}
                            className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3 font-bold text-rose-700">{s.code}</td>
                      <td className="py-3 px-3 font-bold text-ink-900">{s.name}</td>
                      <td className="py-3 px-3 capitalize">{s.type.replace('_', ' ')}</td>
                      <td className="py-3 px-3">
                        <div>{s.contactPerson}</div>
                        <div className="text-[10px] text-ink-500">{s.phone}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div>{s.creditDays > 0 ? `${s.creditDays} Credit Days` : 'Immediate / Cash'}</div>
                        <div className="text-[10px] text-ink-500">{s.paymentTerms || (s.creditDays > 0 ? `Net ${s.creditDays} Days` : 'No Credit Terms')}</div>
                      </td>
                      <td className="py-3 px-3 text-right">{formatINR(s.openingBalance)}</td>
                      <td className="py-3 px-3 text-center">
                        <button
                          onClick={() => toggleSupplierActive(s.id)}
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border transition ${
                            s.active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-gray-100 text-gray-500 border-gray-300 hover:bg-gray-200'
                          }`}
                        >
                          {s.active ? 'Active' : 'Archived'}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleOpenEdit(s)}
                            className="p-1.5 text-ink-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            title="Edit Supplier"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget({ type: 'supplier', id: s.id, name: s.name })}
                            className="p-1.5 text-rose-600 hover:text-rose-800 rounded-lg hover:bg-rose-50"
                            title="Delete Supplier (if unreferenced)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* MOBILE CAROUSEL FOR SPECIES */}
        {activeTab === 'species' && mobileViewMode === 'cards' && (
          <div className="sm:hidden p-4">
            <Carousel
              ariaLabel="Species Record Cards"
              style="peeking"
              depthEffect="subtle"
              cardWidthClass="w-[85%]"
              showIndicators={true}
              showArrows={true}
              showCount={true}
              emptyStateMessage="No purchase species added yet."
              viewAllLink={{
                label: 'View full table',
                onClick: () => setMobileViewMode('table'),
                showEndCard: true,
                endCardTitle: 'Species Register Table',
                endCardDescription: 'Switch to full table view.'
              }}
            >
              {purchaseSpecies.map((sp) => (
                <div key={sp.id} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs space-y-3 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                          {sp.code}
                        </span>
                        <h4 className="font-bold text-ink-900 text-sm mt-1">{sp.name}</h4>
                        {sp.scientificName && <p className="text-[10px] italic text-ink-400">{sp.scientificName}</p>}
                      </div>
                      <button
                        onClick={() => togglePurchaseSpeciesActive(sp.id)}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition shrink-0 ${
                          sp.active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-100 text-gray-500 border-gray-300'
                        }`}
                      >
                        {sp.active ? 'Active' : 'Archived'}
                      </button>
                    </div>

                    <div className="pt-2 mt-2 border-t border-gray-100 space-y-1 text-xs">
                      <div className="text-ink-600"><span className="text-ink-400 font-medium">Category:</span> {sp.category}</div>
                      <div className="text-ink-600"><span className="text-ink-400 font-medium">Form:</span> {sp.productForm || 'N/A'}</div>
                      <div className="text-ink-600"><span className="text-ink-400 font-medium">Processing:</span> {sp.processingType || 'N/A'}</div>
                      {sp.hsCode && <div className="text-ink-600"><span className="text-ink-400 font-medium">HSN:</span> {sp.hsCode}</div>}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-gray-100 flex items-center justify-end gap-1">
                    <button
                      onClick={() => handleOpenEdit(sp)}
                      className="p-1.5 text-ink-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                      title="Edit Species"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget({ type: 'species', id: sp.id, name: sp.name })}
                      className="p-1.5 text-rose-600 hover:text-rose-800 rounded-lg hover:bg-rose-50"
                      title="Delete Species"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </Carousel>
          </div>
        )}

        {/* SPECIES TABLE */}
        {activeTab === 'species' && (
          <div className={`${mobileViewMode === 'cards' ? 'hidden sm:block' : 'block'} overflow-x-auto`}>
            {purchaseSpecies.length === 0 ? (
              <div className="py-16 text-center text-ink-500 space-y-3">
                <Inbox className="w-10 h-10 mx-auto text-gray-300" />
                <p className="font-semibold text-sm text-ink-700">No purchase species added yet</p>
                <p className="text-xs max-w-sm mx-auto">
                  Click <strong>Add New Species</strong> to register your raw seafood varieties (e.g. Vannamei, Tiger, Tuna).
                </p>
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-[11px] font-bold text-ink-500 uppercase border-b border-gray-200">
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allCurrentSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someCurrentSelected;
                        }}
                        onChange={handleToggleSelectAll}
                        className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                        title={allCurrentSelected ? 'Deselect all' : 'Select all'}
                      />
                    </th>
                    <th className="py-2.5 px-3">Code</th>
                    <th className="py-2.5 px-3">Species Name</th>
                    <th className="py-2.5 px-3">Species Head</th>
                    <th className="py-2.5 px-3">Scientific Name</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Product Form</th>
                    <th className="py-2.5 px-3">Processing Type</th>
                    <th className="py-2.5 px-3">HSN Code</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-medium">
                  {purchaseSpecies.map((sp) => {
                    const isSelected = selectedIds.includes(sp.id);
                    return (
                      <tr
                        key={sp.id}
                        className={`hover:bg-rose-50/30 transition-colors ${
                          isSelected ? 'bg-rose-50/70 font-medium' : ''
                        }`}
                      >
                        <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(sp.id)}
                            className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3 font-bold text-rose-700">{sp.code}</td>
                      <td className="py-3 px-3 font-bold text-ink-900">{sp.name}</td>
                      <td className="py-3 px-3">
                        {sp.speciesHeadName ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                            <Layers className="w-2.5 h-2.5" />
                            {sp.speciesHeadName}
                          </span>
                        ) : (
                          <span className="text-[11px] text-amber-600 italic">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 px-3 italic text-ink-500">{sp.scientificName}</td>
                      <td className="py-3 px-3">{sp.category}</td>
                      <td className="py-3 px-3 text-ink-700 font-medium">{sp.productForm || 'Standard'}</td>
                      <td className="py-3 px-3 text-ink-700 font-medium">{sp.processingType || 'Block Frozen'}</td>
                      <td className="py-3 px-3">
                        {sp.hsCode ? (
                          <span className="font-mono text-[11px] font-bold bg-gray-100 text-gray-800 px-2 py-0.5 rounded border border-gray-200 inline-block">
                            {sp.hsCode}
                          </span>
                        ) : (
                          <span className="text-gray-400 italic text-[11px]">Not set</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          onClick={() => togglePurchaseSpeciesActive(sp.id)}
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                            sp.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500 border-gray-300'
                          }`}
                        >
                          {sp.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleOpenEdit(sp)}
                            className="p-1.5 text-ink-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            title="Edit Species"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget({ type: 'species', id: sp.id, name: sp.name })}
                            className="p-1.5 text-rose-600 hover:text-rose-800 rounded-lg hover:bg-rose-50"
                            title="Delete Species"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* EXPENSES TABLE */}
        {activeTab === 'expenses' && (
          <div className="overflow-x-auto">
            {expenseTypes.length === 0 ? (
              <div className="py-16 text-center text-ink-500 space-y-3">
                <Inbox className="w-10 h-10 mx-auto text-gray-300" />
                <p className="font-semibold text-sm text-ink-700">No dynamic expense heads configured</p>
                <p className="text-xs max-w-sm mx-auto">
                  Click <strong>Add New Dynamic Expense Head</strong> to create cost heads (e.g. Ice, Vehicle Rent, Dalali, Labour).
                </p>
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-[11px] font-bold text-ink-500 uppercase border-b border-gray-200">
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allCurrentSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someCurrentSelected;
                        }}
                        onChange={handleToggleSelectAll}
                        className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                        title={allCurrentSelected ? 'Deselect all' : 'Select all'}
                      />
                    </th>
                    <th className="py-2.5 px-3">Code</th>
                    <th className="py-2.5 px-3">Expense Head Name</th>
                    <th className="py-2.5 px-3">Accounting Category</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-medium">
                  {expenseTypes.map((e) => {
                    const isSelected = selectedIds.includes(e.id);
                    return (
                      <tr
                        key={e.id}
                        className={`hover:bg-rose-50/30 transition-colors ${
                          isSelected ? 'bg-rose-50/70 font-medium' : ''
                        }`}
                      >
                        <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(e.id)}
                            className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3 font-bold text-rose-700">{e.code}</td>
                      <td className="py-3 px-3 font-bold text-ink-900">{e.name}</td>
                      <td className="py-3 px-3 text-ink-500">{e.category}</td>
                      <td className="py-3 px-3 text-center">
                        <button
                          onClick={() => toggleExpenseTypeActive(e.id)}
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                            e.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500'
                          }`}
                        >
                          {e.active ? 'Active' : 'Archived'}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button onClick={() => handleOpenEdit(e)} className="p-1.5 text-ink-500 hover:text-rose-600 rounded-lg hover:bg-rose-50">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => setDeleteTarget({ type: 'expense', id: e.id, name: e.name })} className="p-1.5 text-rose-600 hover:text-rose-800 rounded-lg hover:bg-rose-50">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* GRADES, SIZES, COUNTS, LOCATIONS, ACCOUNTS TABLES */}
        {(activeTab === 'grades' || activeTab === 'sizes' || activeTab === 'counts' || activeTab === 'locations' || activeTab === 'accounts') && (
          <div className="p-4 text-xs">
            {currentTabItems.length > 0 && (
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100">
                <label className="flex items-center gap-2 text-xs font-semibold text-ink-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allCurrentSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someCurrentSelected;
                    }}
                    onChange={handleToggleSelectAll}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                  />
                  <span>Select All {tabs.find((t) => t.id === activeTab)?.label} ({currentTabItems.length})</span>
                </label>
              </div>
            )}

            {activeTab === 'grades' && (
              grades.length === 0 ? (
                <div className="py-12 text-center text-ink-500">No grades registered yet. Add Grade A, B, Live, or Rejects.</div>
              ) : (
                <>
                  {mobileViewMode === 'cards' && (
                    <div className="sm:hidden mb-4">
                      <Carousel
                        ariaLabel="Grades Record Cards"
                        style="peeking"
                        depthEffect="subtle"
                        cardWidthClass="w-[85%]"
                        showIndicators={true}
                        showArrows={true}
                        showCount={true}
                        emptyStateMessage="No grades registered yet."
                        viewAllLink={{
                          label: 'View full list',
                          onClick: () => setMobileViewMode('table'),
                          showEndCard: true,
                          endCardTitle: 'Grades Register',
                          endCardDescription: 'Switch to full list view.'
                        }}
                      >
                        {grades.map((g) => (
                          <div key={g.id} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs space-y-3 flex flex-col justify-between h-full">
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span className="font-mono text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                                    {g.code}
                                  </span>
                                  <h4 className="font-bold text-ink-900 text-sm mt-1">{g.name}</h4>
                                </div>
                                <button
                                  onClick={() => toggleGradeActive(g.id)}
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition shrink-0 ${
                                    g.active
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-gray-100 text-gray-500 border-gray-300'
                                  }`}
                                >
                                  {g.active ? 'Active' : 'Archived'}
                                </button>
                              </div>
                              {g.description && <p className="text-xs text-ink-500 mt-2">{g.description}</p>}
                            </div>
                            <div className="pt-2 border-t border-gray-100 flex items-center justify-end gap-1">
                              <button onClick={() => handleOpenEdit(g)} className="p-1.5 text-ink-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"><Pencil className="w-3.5 h-3.5" /></button>
                              <button onClick={() => setDeleteTarget({ type: 'grade', id: g.id, name: g.name })} className="p-1.5 text-rose-600 hover:text-rose-800 rounded-lg hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </div>
                        ))}
                      </Carousel>
                    </div>
                  )}

                  <ul className={`${mobileViewMode === 'cards' ? 'hidden sm:block' : 'block'} divide-y divide-gray-100`}>
                    {grades.map((g) => {
                      const isSelected = selectedIds.includes(g.id);
                      return (
                        <li
                          key={g.id}
                          className={`py-2.5 px-2 rounded-xl flex justify-between items-center transition ${
                            isSelected ? 'bg-rose-50/70 font-medium' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectRow(g.id)}
                              className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                            />
                            <div>
                              <strong className="text-ink-900">{g.name}</strong> ({g.code})
                              <p className="text-[11px] text-ink-500">{g.description}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button onClick={() => handleOpenEdit(g)} className="p-1.5 text-ink-500 hover:text-rose-600"><Pencil className="w-3.5 h-3.5" /></button>
                            <button onClick={() => setDeleteTarget({ type: 'grade', id: g.id, name: g.name })} className="p-1.5 text-rose-600 hover:text-rose-800"><Trash2 className="w-3.5 h-3.5" /></button>
                            <button
                              onClick={() => toggleGradeActive(g.id)}
                              className={`px-2.5 py-0.5 rounded-full font-semibold border ${
                                g.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500'
                              }`}
                            >
                              {g.active ? 'Active' : 'Inactive'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )
            )}

            {activeTab === 'sizes' && (
              sizes.length === 0 ? (
                <div className="py-12 text-center text-ink-500">No physical sizes configured yet. Add Small, Medium, Large, Extra Large, etc.</div>
              ) : (
                <>
                  {mobileViewMode === 'cards' && (
                    <div className="sm:hidden mb-4">
                      <Carousel
                        ariaLabel="Sizes Record Cards"
                        style="peeking"
                        depthEffect="subtle"
                        cardWidthClass="w-[85%]"
                        showIndicators={true}
                        showArrows={true}
                        showCount={true}
                        emptyStateMessage="No sizes configured yet."
                        viewAllLink={{
                          label: 'View full grid',
                          onClick: () => setMobileViewMode('table'),
                          showEndCard: true,
                          endCardTitle: 'Sizes Register',
                          endCardDescription: 'Switch to full grid view.'
                        }}
                      >
                        {sizes.map((sz) => (
                          <div key={sz.id} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs space-y-3 flex flex-col justify-between h-full">
                            <div>
                              <span className="font-mono text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                                {sz.code}
                              </span>
                              <h4 className="font-bold text-ink-900 text-sm mt-1">{sz.name}</h4>
                              {sz.description && <p className="text-xs text-ink-500 mt-1">{sz.description}</p>}
                            </div>
                            <div className="pt-2 border-t border-gray-100 flex items-center justify-end gap-1">
                              <button onClick={() => handleOpenEdit(sz)} className="p-1.5 text-ink-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"><Pencil className="w-3.5 h-3.5" /></button>
                              <button onClick={() => setDeleteTarget({ type: 'size', id: sz.id, name: sz.name })} className="p-1.5 text-rose-600 hover:text-rose-800 rounded-lg hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </div>
                        ))}
                      </Carousel>
                    </div>
                  )}

                  <div className={`${mobileViewMode === 'cards' ? 'hidden sm:grid' : 'grid'} grid-cols-2 sm:grid-cols-4 gap-3`}>
                    {sizes.map((sz) => {
                      const isSelected = selectedIds.includes(sz.id);
                      return (
                        <div
                          key={sz.id}
                          className={`p-3 rounded-xl border flex justify-between items-center transition ${
                            isSelected ? 'bg-rose-50/70 border-rose-300 ring-1 ring-rose-400' : 'bg-gray-50 border-gray-200'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectRow(sz.id)}
                              className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                            />
                            <div>
                              <span className="font-bold text-ink-900 block">{sz.name}</span>
                              <span className="text-[10px] text-ink-500 block">{sz.description || sz.code}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button onClick={() => handleOpenEdit(sz)} className="p-1 text-ink-500 hover:text-rose-600"><Pencil className="w-3 h-3" /></button>
                            <button onClick={() => setDeleteTarget({ type: 'size', id: sz.id, name: sz.name })} className="p-1 text-rose-600 hover:text-rose-800"><Trash2 className="w-3 h-3" /></button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )
            )}

            {activeTab === 'counts' && (
              counts.length === 0 ? (
                <div className="py-12 text-center text-ink-500">No piece counts configured yet. Add 10/20, 20/30, 31/40, 41/50, 71/90, 100+, etc.</div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {counts.map((cnt) => {
                    const isSelected = selectedIds.includes(cnt.id);
                    return (
                      <div
                        key={cnt.id}
                        className={`p-3 rounded-xl border flex justify-between items-center transition ${
                          isSelected ? 'bg-rose-50/70 border-rose-300 ring-1 ring-rose-400' : 'bg-gray-50 border-gray-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(cnt.id)}
                            className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                          />
                          <div>
                            <span className="font-bold text-ink-900 block">{cnt.name}</span>
                            <span className="text-[10px] text-ink-500 block">{cnt.description || cnt.code}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button onClick={() => handleOpenEdit(cnt)} className="p-1 text-ink-500 hover:text-rose-600"><Pencil className="w-3 h-3" /></button>
                          <button onClick={() => setDeleteTarget({ type: 'count', id: cnt.id, name: cnt.name })} className="p-1 text-rose-600 hover:text-rose-800"><Trash2 className="w-3 h-3" /></button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {activeTab === 'locations' && (
              locations.length === 0 ? (
                <div className="py-12 text-center text-ink-500">No landing harbour locations added yet.</div>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {locations.map((loc) => {
                    const isSelected = selectedIds.includes(loc.id);
                    return (
                      <li
                        key={loc.id}
                        className={`py-2.5 px-2 rounded-xl flex justify-between items-center transition ${
                          isSelected ? 'bg-rose-50/70 font-medium' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(loc.id)}
                            className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                          />
                          <div>
                            <strong className="text-ink-900">{loc.name}</strong> ({loc.code})
                            <p className="text-[11px] text-ink-500">{loc.harbourCentre} · {loc.district}, {loc.state}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={() => handleOpenEdit(loc)} className="p-1.5 text-ink-500 hover:text-rose-600"><Pencil className="w-3.5 h-3.5" /></button>
                          <button onClick={() => setDeleteTarget({ type: 'location', id: loc.id, name: loc.name })} className="p-1.5 text-rose-600 hover:text-rose-800"><Trash2 className="w-3.5 h-3.5" /></button>
                          <button
                            onClick={() => toggleLocationActive(loc.id)}
                            className={`px-2.5 py-0.5 rounded-full font-semibold border ${
                              loc.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {loc.active ? 'Active' : 'Inactive'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            )}

            {activeTab === 'accounts' && (
              bankAccounts.length === 0 ? (
                <div className="py-12 text-center text-ink-500">No bank or cash accounts configured yet.</div>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {bankAccounts.map((acc) => {
                    const isSelected = selectedIds.includes(acc.id);
                    return (
                      <li
                        key={acc.id}
                        className={`py-2.5 px-2 rounded-xl flex justify-between items-center transition ${
                          isSelected ? 'bg-rose-50/70 font-medium' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(acc.id)}
                            className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
                          />
                          <div>
                            <strong className="text-ink-900">{acc.name}</strong> ({acc.bank} · {acc.accountType})
                            <p className="text-[11px] text-ink-500">Opening Balance: {formatINR(acc.openingBalance)}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={() => handleOpenEdit(acc)} className="p-1.5 text-ink-500 hover:text-rose-600"><Pencil className="w-3.5 h-3.5" /></button>
                          <button onClick={() => setDeleteTarget({ type: 'account', id: acc.id, name: acc.name })} className="p-1.5 text-rose-600 hover:text-rose-800"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            )}
          </div>
        )}
      </div>
      )}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 bg-ink-900/95 backdrop-blur-md text-white px-5 py-3 rounded-2xl shadow-2xl border border-white/20 text-xs font-semibold">
          <span className="flex items-center gap-2 pr-3 border-r border-white/20 font-bold text-white">
            <span className="w-5 h-5 rounded-full bg-rose-600 flex items-center justify-center text-[11px] font-bold">
              {selectedIds.length}
            </span>
            <span>selected</span>
          </span>

          <button
            onClick={handleBulkExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          {hasStatusToggle && (
            <button
              onClick={handleBulkToggleActive}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 transition"
            >
              <span>Toggle Status</span>
            </button>
          )}

          <button
            onClick={() => setIsBulkDeleteModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Bulk Delete</span>
          </button>

          <button
            onClick={() => setSelectedIds([])}
            className="px-2.5 py-1.5 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition"
          >
            Deselect
          </button>
        </div>
      )}

      {/* ADD / EDIT MODAL */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={`${editingId ? 'Edit' : 'Add'} Master Record: ${tabs.find((t) => t.id === activeTab)?.label.replace(/s$/, '')}`}
        subtitle="Referential integrity protected database entry"
      >
        <form onSubmit={handleSaveEntity} className="space-y-4 text-xs">
          {activeTab === 'suppliers' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Code</label>
                  <input type="text" value={supCode} onChange={(e) => setSupCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Supplier Name</label>
                  <input type="text" value={supName} onChange={(e) => setSupName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Type</label>
                  <select value={supType} onChange={(e) => setSupType(e.target.value as any)} className="w-full p-2 bg-gray-50 border rounded-lg">
                    <option value="boat_owner">Boat Owner</option>
                    <option value="auctioneer_agent">Auctioneer / Agent</option>
                    <option value="trader">Trader</option>
                    <option value="farm">Aquaculture Farm</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Contact Person</label>
                  <input type="text" value={supContact} onChange={(e) => setSupContact(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input type="text" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Credit Days <span className="font-normal text-ink-500 text-[10px]">(Optional)</span></label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0 (Immediate)"
                    value={supCreditDays}
                    onChange={(e) => setSupCreditDays(e.target.value)}
                    className="w-full p-2 bg-gray-50 border rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Payment Terms <span className="font-normal text-ink-500 text-[10px]">(Optional)</span></label>
                  <input
                    type="text"
                    placeholder="e.g. Immediate, Net 15"
                    value={supTerms}
                    onChange={(e) => setSupTerms(e.target.value)}
                    className="w-full p-2 bg-gray-50 border rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Bank Name</label>
                  <input type="text" value={supBank} onChange={(e) => setSupBank(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Account No</label>
                  <input type="text" value={supAcc} onChange={(e) => setSupAcc(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">IFSC Code</label>
                  <input type="text" value={supIfsc} onChange={(e) => setSupIfsc(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'expenses' && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Code</label>
                <input type="text" value={expCode} onChange={(e) => setExpCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Expense Head Name (e.g. Ice, Porter)</label>
                <input type="text" placeholder="e.g. Ice & Salting" value={expName} onChange={(e) => setExpName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <input type="text" value={expCat} onChange={(e) => setExpCat(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
            </div>
          )}

          {activeTab === 'species' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Code</label>
                  <input type="text" value={spCode} onChange={(e) => setSpCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg font-mono text-sm" />
                </div>
                <div>
                  <label className="block font-semibold mb-1 flex items-center justify-between">
                    <span>HSN / HS Code</span>
                    <span className="text-[10px] text-rose-600 font-semibold">GST &amp; Export</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 03061790"
                    value={spHsCode}
                    onChange={(e) => setSpHsCode(e.target.value)}
                    maxLength={12}
                    className="w-full p-2 bg-gray-50 border rounded-lg font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Species Name</label>
                <input type="text" placeholder="e.g. Black Tiger Shrimp" value={spName} onChange={(e) => setSpName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1 flex items-center justify-between">
                  <span>Connected Species Head</span>
                  <span className="text-[10px] text-rose-600 font-semibold">e.g. Ribbonfish, Vannamei</span>
                </label>
                <select
                  value={spSpeciesHeadId}
                  onChange={(e) => setSpSpeciesHeadId(e.target.value)}
                  className="w-full p-2 bg-gray-50 border rounded-lg text-sm font-medium"
                >
                  <option value="">-- Select Species Head (Optional) --</option>
                  {speciesHeads.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Scientific Name</label>
                <input type="text" placeholder="e.g. Penaeus monodon" value={spScientific} onChange={(e) => setSpScientific(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <input type="text" value={spCategory} onChange={(e) => setSpCategory(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Product Form (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Headless Shell-On (HLSO), PD, Fillets"
                    value={spProductForm}
                    onChange={(e) => setSpProductForm(e.target.value)}
                    className="w-full p-2 bg-gray-50 border rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Processing Type (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Block Frozen, IQF, Blast Frozen"
                    value={spProcessingType}
                    onChange={(e) => setSpProcessingType(e.target.value)}
                    className="w-full p-2 bg-gray-50 border rounded-lg"
                  />
                </div>
              </div>
              <p className="text-[11px] text-ink-600 bg-rose-50/70 border border-rose-200 p-2.5 rounded-lg leading-relaxed">
                💡 <strong>HSN / Tariff Code:</strong> Harmonized System code is auto-populated into Commercial Sales Invoices, Export Shipping Bills, and GST Invoices (e.g., <code>03061790</code> for Shrimps, <code>03074310</code> for Squid, <code>03038990</code> for Marine Fish).
              </p>
            </div>
          )}

          {activeTab === 'grades' && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Code</label>
                <input type="text" value={grdCode} onChange={(e) => setGrdCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Grade Name</label>
                <input type="text" placeholder="e.g. Grade A" value={grdName} onChange={(e) => setGrdName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Description</label>
                <input type="text" value={grdDesc} onChange={(e) => setGrdDesc(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
            </div>
          )}

          {activeTab === 'sizes' && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Code</label>
                <input type="text" value={szCode} onChange={(e) => setSzCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Size Name (e.g. Small, Medium, Large, 1-2kg)</label>
                <input type="text" placeholder="e.g. Medium (500g - 1kg)" value={szName} onChange={(e) => setSzName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Description</label>
                <input type="text" placeholder="e.g. Fish weighing 500g to 1kg" value={szDesc} onChange={(e) => setSzDesc(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
            </div>
          )}

          {activeTab === 'counts' && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Code</label>
                <input type="text" value={cntCode} onChange={(e) => setCntCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Piece Count (e.g. 10/20, 20/30, 41/50, 100+)</label>
                <input type="text" placeholder="e.g. 20/30 count" value={cntName} onChange={(e) => setCntName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Description</label>
                <input type="text" placeholder="e.g. 20 to 30 pcs per Kg" value={cntDesc} onChange={(e) => setCntDesc(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
            </div>
          )}

          {activeTab === 'locations' && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Code</label>
                <input type="text" value={locCode} onChange={(e) => setLocCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Harbour / Location Name</label>
                <input type="text" placeholder="e.g. Kochi Fisheries Harbour" value={locName} onChange={(e) => setLocName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">District</label>
                  <input type="text" value={locDistrict} onChange={(e) => setLocDistrict(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">State</label>
                  <input type="text" value={locState} onChange={(e) => setLocState(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Wharf / Landing Centre</label>
                <input type="text" value={locWharf} onChange={(e) => setLocWharf(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
            </div>
          )}

          {activeTab === 'accounts' && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Code</label>
                <input type="text" value={accCode} onChange={(e) => setAccCode(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Account Display Name</label>
                <input type="text" placeholder="e.g. HDFC Current Account" value={accName} onChange={(e) => setAccName(e.target.value)} required className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Bank Name</label>
                  <input type="text" value={accBank} onChange={(e) => setAccBank(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Account Type</label>
                  <select value={accType} onChange={(e) => setAccType(e.target.value as any)} className="w-full p-2 bg-gray-50 border rounded-lg">
                    <option value="Current">Current</option>
                    <option value="Savings">Savings</option>
                    <option value="Cash Float">Cash Float</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Opening Balance (₹)</label>
                <input type="number" step="0.01" value={accOpening} onChange={(e) => setAccOpening(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg" />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 border rounded-xl">Cancel</button>
            <button type="submit" className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl">
              {editingId ? 'Update Record' : 'Save Record'}
            </button>
          </div>
        </form>
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      <Modal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Confirm Master Record Deletion"
        subtitle="This action cannot be undone if the record is removed"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-ink-700">
            Are you sure you want to permanently delete <strong>{deleteTarget?.name}</strong>?
          </p>
          <p className="text-ink-500 text-[11px] bg-amber-50 p-3 rounded-xl border border-amber-200 text-amber-900">
            Note: Records with existing purchase or accounting transaction history cannot be deleted and should be marked as "Archived" instead.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-4 py-2 rounded-xl border border-gray-200 text-ink-700 font-semibold hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold transition shadow-xs"
            >
              Confirm Delete
            </button>
          </div>
        </div>
      </Modal>
      {/* Bulk Delete Confirmation Modal */}
      <Modal
        isOpen={isBulkDeleteModalOpen}
        onClose={() => setIsBulkDeleteModalOpen(false)}
        title={`Delete ${selectedIds.length} ${tabs.find((t) => t.id === activeTab)?.label} Records`}
        subtitle="This action cannot be undone for unreferenced records"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-ink-700">
            Are you sure you want to delete <strong>{selectedIds.length}</strong> selected {tabs.find((t) => t.id === activeTab)?.label.toLowerCase()} records?
          </p>
          <p className="text-ink-500 text-[11px] bg-amber-50 p-3 rounded-xl border border-amber-200 text-amber-900">
            Note: Records with existing purchase or accounting transaction history cannot be deleted and should be marked as "Archived" / "Inactive" instead.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={() => setIsBulkDeleteModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-gray-200 text-ink-700 font-semibold hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleBulkConfirmDelete}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold transition shadow-xs"
            >
              Confirm Delete Selected
            </button>
          </div>
        </div>
      </Modal>
      {/* Purge Procurement Data Confirmation Modal */}
      <Modal
        isOpen={isPurgeModalOpen}
        onClose={() => setIsPurgeModalOpen(false)}
        title="Confirm Purge of Procurement Data"
        subtitle="Delete all purchase transactions and master reference data"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-ink-700 font-medium">
            Are you sure you want to delete all purchase transactions and master reference data from the purchase module?
          </p>
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 space-y-1">
            <span className="font-bold text-rose-800 uppercase text-[10px] tracking-wider block">Procurement Module Purge</span>
            <p className="text-[11px] leading-relaxed">
              All <strong>purchases, voucher payments, purchase returns, suppliers, harbour locations, grades, sizes, counts, landing expenses, and bank accounts</strong> will be permanently wiped. Commercial Export Invoices and Sales Masters remain completely untouched.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={() => setIsPurgeModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-gray-200 text-ink-700 font-semibold hover:bg-gray-50 transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                purgePurchaseModuleData();
                setIsPurgeModalOpen(false);
              }}
              className="px-4 py-2 rounded-full font-bold text-white bg-rose-700 hover:bg-rose-800 transition shadow-xs"
            >
              Confirm Purge
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
