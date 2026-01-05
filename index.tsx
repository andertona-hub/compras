import React, { useState, useEffect, useMemo, useCallback } from 'react';
import ReactDOM from 'react-dom/client';
import { GoogleGenAI, Type } from "@google/genai";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { 
  ShoppingBag, 
  Plus, 
  Package, 
  Truck, 
  CheckCircle, 
  Search, 
  ExternalLink, 
  FileText, 
  LayoutDashboard,
  History,
  Sheet,
  Filter,
  ChevronDown,
  XCircle, 
  RotateCcw,
  ClipboardList,
  Trash2,
  LifeBuoy,
  AlertTriangle,
  Calendar,
  Wallet,
  User,
  Users,
  Database,
  Download,
  Upload,
  RefreshCw,
  ArrowUpDown,
  Store,
  Wand2,
  AlertCircle,
  Hash,
  Link as LinkIcon,
  CheckSquare,
  Square,
  X
} from 'lucide-react';

// --- TYPES ---
export enum OrderStatus {
  ORDERED = 'Pendiente',
  PARTIALLY_SHIPPED = 'Parcialmente Enviado',
  SHIPPED = 'Enviado',
  PARTIALLY_RECEIVED = 'Parcialmente Recibido',
  RECEIVED = 'Recibido',
  RETURNED = 'Devuelto',
  CLAIMED = 'Reclamado'
}

export type OrderCategory = 'personal' | 'familiar';

export interface OrderItem {
  name: string;
  status: OrderStatus;
}

export interface Order {
  id: string;
  title: string; 
  date: string; // ISO string
  productName: string; 
  items: OrderItem[]; 
  storeName: string;
  amount: number;
  currency: string;
  status: OrderStatus;
  category: OrderCategory; 
  orderReference?: string; 
  orderUrl?: string; 
  trackingNumber?: string;
  carrier?: string;
  invoiceFileName?: string; 
  notes?: string;
  contactInfo?: string; 
  receivedDate?: string; 
}

export interface ParsingResult {
  title?: string;
  date?: string;
  productName?: string;
  items?: string[];
  storeName?: string;
  amount?: number;
  currency?: string;
  contactInfo?: string;
  orderReference?: string;
}

// --- SERVICES ---

// Storage Service
const STORAGE_KEY = 'purchase_tracker_data_v1';
const LEGACY_KEY = 'purchase_tracker_data'; 
const BACKUP_KEY = 'purchase_tracker_data_backup'; 
const CORRUPTION_KEY_PREFIX = 'purchase_tracker_corrupted_';

const generateId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try { return crypto.randomUUID(); } catch (e) {}
  }
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
};

const calculateGlobalStatus = (items: OrderItem[], currentStatus: OrderStatus): OrderStatus => {
  if (!items || items.length === 0) return currentStatus;
  const allReceived = items.every(i => i.status === OrderStatus.RECEIVED || i.status === OrderStatus.RETURNED);
  if (allReceived) return OrderStatus.RECEIVED;
  const allShippedOrBetter = items.every(i => 
    i.status === OrderStatus.SHIPPED || 
    i.status === OrderStatus.PARTIALLY_RECEIVED || 
    i.status === OrderStatus.RECEIVED ||
    i.status === OrderStatus.RETURNED
  );
  if (allShippedOrBetter) return OrderStatus.SHIPPED;
  const anyReceived = items.some(i => i.status === OrderStatus.RECEIVED);
  if (anyReceived) return OrderStatus.PARTIALLY_RECEIVED;
  const anyShipped = items.some(i => i.status === OrderStatus.SHIPPED);
  if (anyShipped) return OrderStatus.PARTIALLY_SHIPPED;
  if (currentStatus === OrderStatus.CLAIMED) return OrderStatus.CLAIMED;
  return OrderStatus.ORDERED;
};

const getOrders = (): Order[] => {
  try {
    let data = localStorage.getItem(STORAGE_KEY);
    let source = 'current';
    if (!data || data === '[]' || data === 'null') {
      const legacyData = localStorage.getItem(LEGACY_KEY);
      if (legacyData && legacyData !== '[]') {
        data = legacyData;
        source = 'legacy';
      }
    }
    if (!data || data === '[]' || data === 'null') {
       const backupData = localStorage.getItem(BACKUP_KEY);
       if (backupData && backupData.length > 5) { 
         console.warn("Datos principales vacíos, usando backup automático.");
         data = backupData;
         source = 'backup';
       }
    }
    if (!data) return [];
    let parsedData;
    try {
      parsedData = JSON.parse(data);
    } catch (e) {
      console.error("JSON Error:", e);
      return [];
    }
    if (!Array.isArray(parsedData)) return [];
    const sanitizedOrders = parsedData.map((order: any) => {
      let status = Object.values(OrderStatus).includes(order.status) ? order.status : OrderStatus.ORDERED;
      let items: OrderItem[] = Array.isArray(order.items) ? order.items : [];
      if (items.length === 0 && order.productName) {
         const cleanLines = order.productName
            .split(/\n|•/)
            .map((s: string) => s.trim())
            .filter((s: string) => s.length > 0);
         if (cleanLines.length > 0) {
            items = cleanLines.map((name: string) => ({ name, status: status }));
         } else {
            items = [{ name: order.productName, status: status }];
         }
      }
      items = items.map(i => ({
         name: i.name || 'Producto',
         status: Object.values(OrderStatus).includes(i.status) ? i.status : status
      }));
      return {
        ...order,
        id: order.id || generateId(),
        title: order.title || order.productName || 'Pedido sin título',
        productName: order.productName || 'Producto desconocido',
        items: items,
        storeName: order.storeName || 'Tienda desconocida',
        date: order.date || new Date().toISOString().split('T')[0],
        amount: Number(order.amount) || 0,
        currency: order.currency || 'EUR',
        status: status,
        category: order.category || 'personal',
        orderReference: order.orderReference || '',
        orderUrl: order.orderUrl || '',
        trackingNumber: order.trackingNumber || '',
        carrier: order.carrier || '',
        invoiceFileName: order.invoiceFileName || '',
        notes: order.notes || '',
        contactInfo: order.contactInfo || '',
        receivedDate: order.receivedDate || ''
      };
    });
    if (source === 'legacy') {
      try {
        const json = JSON.stringify(sanitizedOrders);
        localStorage.setItem(STORAGE_KEY, json);
        localStorage.setItem(BACKUP_KEY, json);
      } catch (e) { }
    }
    return sanitizedOrders;
  } catch (error) {
    return [];
  }
};

const saveOrder = (order: Order): Order[] => {
  const currentOrders = getOrders();
  const existingIndex = currentOrders.findIndex(o => o.id === order.id);
  const calculatedStatus = calculateGlobalStatus(order.items, order.status);
  const orderToSave = { ...order, status: calculatedStatus };
  let newOrders;
  if (existingIndex >= 0) {
    newOrders = [...currentOrders];
    newOrders[existingIndex] = orderToSave;
  } else {
    newOrders = [orderToSave, ...currentOrders];
  }
  try {
    const json = JSON.stringify(newOrders);
    localStorage.setItem(STORAGE_KEY, json);
    localStorage.setItem(BACKUP_KEY, json);
  } catch (error: any) {
    if (error.name === 'QuotaExceededError') {
       alert("¡ALERTA! El almacenamiento local está lleno.");
    }
    return currentOrders; 
  }
  return newOrders;
};

const deleteOrder = (id: string): Order[] => {
  const orders = getOrders();
  const newOrders = orders.filter(o => o.id !== id);
  try {
    const json = JSON.stringify(newOrders);
    localStorage.setItem(STORAGE_KEY, json);
    localStorage.setItem(BACKUP_KEY, json);
  } catch(e) {}
  return newOrders;
};

const downloadBackup = (orders: Order[]) => {
  const backupObject = { version: 2, timestamp: new Date().toISOString(), source: 'tracker_ai_app', data: orders };
  const dataStr = JSON.stringify(backupObject, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tracker_backup_${new Date().toISOString().split('T')[0]}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const restoreFromJSON = (file: File): Promise<Order[]> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        if (!content) return reject(new Error("Archivo vacío"));
        let parsed;
        try { parsed = JSON.parse(content); } catch (jsonErr) { return reject(new Error("El archivo no es un JSON válido.")); }
        
        // Simple search for array
        const findArray = (obj: any): any[] | null => {
            if (Array.isArray(obj)) return obj;
            if (typeof obj === 'object' && obj !== null) {
                if (Array.isArray(obj.data)) return findArray(obj.data);
                for (const k in obj) if (Array.isArray(obj[k])) return obj[k];
            }
            return null;
        }
        const ordersArray = findArray(parsed);

        if (Array.isArray(ordersArray)) {
          const recoveredOrders = ordersArray.map((order: any) => ({
             ...order,
             id: order.id || generateId(), 
             items: Array.isArray(order.items) ? order.items : [{name: order.productName || 'Producto', status: order.status || OrderStatus.ORDERED}],
             status: order.status || OrderStatus.ORDERED,
             date: order.date || new Date().toISOString().split('T')[0],
             amount: Number(order.amount) || 0
          }));
          const json = JSON.stringify(recoveredOrders);
          localStorage.setItem(STORAGE_KEY, json);
          localStorage.setItem(BACKUP_KEY, json); 
          resolve(recoveredOrders);
        } else {
          reject(new Error("No se encontró una lista válida."));
        }
      } catch (err) { reject(new Error("Error inesperado.")); }
    };
    reader.onerror = () => reject(new Error("Error de lectura"));
    reader.readAsText(file);
  });
};

const attemptAutoRecovery = (): Order[] => {
  try {
    const backup = localStorage.getItem(BACKUP_KEY);
    if (backup) {
      const parsed = JSON.parse(backup);
      if (Array.isArray(parsed) && parsed.length > 0) {
        localStorage.setItem(STORAGE_KEY, backup);
        return parsed;
      }
    }
  } catch (e) { }
  return [];
};

const exportToCSV = (orders: Order[]): void => {
  const receivedOrders = orders.filter(o => o.status === OrderStatus.RECEIVED || o.status === OrderStatus.RETURNED);
  if (receivedOrders.length === 0) { alert("No hay pedidos para exportar."); return; }
  const headers = ['ID', 'Ref', 'Título', 'Productos', 'Tienda', 'Fecha', 'Entrega', 'Importe', 'Estado'];
  const csvContent = [
    headers.join(','),
    ...receivedOrders.map(o => [
      o.id,
      `"${(o.orderReference || '').replace(/"/g, '""')}"`,
      `"${(o.title || '').replace(/"/g, '""')}"`,
      `"${o.items.map(i => i.name).join('; ').replace(/"/g, '""')}"`,
      `"${o.storeName.replace(/"/g, '""')}"`,
      o.date,
      o.receivedDate || '',
      o.amount,
      o.status
    ].join(','))
  ].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', `tracker_export.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// Gemini Service
const parseEmailWithGemini = async (emailText: string): Promise<ParsingResult> => {
  if (!process.env.API_KEY) {
    throw new Error("API Key faltante.");
  }
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Analiza el texto y extrae: Título, Lista de productos, Referencia, Contacto. Texto: "${emailText}"`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            date: { type: Type.STRING },
            products: { type: Type.ARRAY, items: { type: Type.STRING } },
            storeName: { type: Type.STRING },
            orderReference: { type: Type.STRING },
            amount: { type: Type.NUMBER },
            currency: { type: Type.STRING },
            contactInfo: { type: Type.STRING }
          },
          required: ["products", "amount", "title"]
        }
      }
    });
    if (response.text) {
      const data = JSON.parse(response.text);
      let formattedProductName = "";
      if (data.products && Array.isArray(data.products) && data.products.length > 0) {
         formattedProductName = data.products.map((p: string) => `• ${p}`).join('\n');
      }
      return {
        title: data.title,
        date: data.date,
        productName: formattedProductName,
        items: data.products || [],
        storeName: data.storeName,
        orderReference: data.orderReference,
        amount: data.amount,
        currency: data.currency,
        contactInfo: data.contactInfo
      } as ParsingResult;
    }
    throw new Error("No respuesta del modelo.");
  } catch (error) {
    console.error("Gemini Error:", error);
    throw error;
  }
};

// --- COMPONENTS ---

const VolatileWarning = () => {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return (
    <div className="bg-amber-50 border-b border-amber-200 px-4 py-3 flex items-start sm:items-center justify-between gap-4 text-amber-900 text-xs sm:text-sm">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
        <div>
          <span className="font-bold">Aviso:</span> Datos guardados solo en navegador. Descarga copias de seguridad frecuentemente.
        </div>
      </div>
      <button onClick={() => setVisible(false)} className="p-1 hover:bg-amber-100 rounded">
        <XCircle className="w-5 h-5 opacity-50" />
      </button>
    </div>
  );
};

const StatusBadge = ({ status }: { status: OrderStatus }) => {
  const styles = {
    [OrderStatus.ORDERED]: "bg-blue-100 text-blue-700 border-blue-200",
    [OrderStatus.PARTIALLY_SHIPPED]: "bg-indigo-100 text-indigo-700 border-indigo-200",
    [OrderStatus.SHIPPED]: "bg-amber-100 text-amber-700 border-amber-200",
    [OrderStatus.PARTIALLY_RECEIVED]: "bg-teal-100 text-teal-700 border-teal-200",
    [OrderStatus.RECEIVED]: "bg-green-100 text-green-700 border-green-200",
    [OrderStatus.RETURNED]: "bg-rose-100 text-rose-700 border-rose-200",
    [OrderStatus.CLAIMED]: "bg-orange-100 text-orange-700 border-orange-200",
  };
  const icons = {
    [OrderStatus.ORDERED]: Package,
    [OrderStatus.PARTIALLY_SHIPPED]: Truck,
    [OrderStatus.SHIPPED]: Truck,
    [OrderStatus.PARTIALLY_RECEIVED]: CheckCircle,
    [OrderStatus.RECEIVED]: CheckCircle,
    [OrderStatus.RETURNED]: XCircle,
    [OrderStatus.CLAIMED]: AlertTriangle,
  };
  const Icon = icons[status] || Package;
  return (
    <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${styles[status]}`}>
      <Icon className="w-3.5 h-3.5" />
      {status}
    </span>
  );
};

const StoreLogo = ({ storeName, orderUrl, status }: { storeName: string, orderUrl?: string, status: OrderStatus }) => {
  const [imgError, setImgError] = useState(false);
  const logoUrl = useMemo(() => {
    let domain = '';
    if (orderUrl) {
      try { domain = new URL(orderUrl).hostname.replace('www.', ''); } catch (e) {}
    }
    if (!domain && storeName) {
      const cleanName = storeName.toLowerCase().replace(/[^a-z0-9]/g, '');
      domain = storeName.includes('.') ? storeName : `${cleanName}.com`;
    }
    return `https://logo.clearbit.com/${domain}`;
  }, [storeName, orderUrl]);

  if (imgError || !storeName) {
    return (
      <div className={`w-12 h-12 flex items-center justify-center rounded-xl shrink-0 transition-colors ${status === OrderStatus.CLAIMED ? 'bg-orange-100 text-orange-600' : 'bg-slate-100 text-slate-600'}`}>
        {status === OrderStatus.CLAIMED ? <AlertTriangle className="w-6 h-6" /> : <ShoppingBag className="w-6 h-6" />}
      </div>
    );
  }
  return (
    <div className="w-12 h-12 rounded-xl overflow-hidden bg-white border border-slate-200 shrink-0 flex items-center justify-center p-1">
      <img src={logoUrl} alt={storeName} onError={() => setImgError(true)} className="w-full h-full object-contain" loading="lazy" />
    </div>
  );
};

const OrderTimeline = ({ status }: { status: OrderStatus }) => {
  const steps = [OrderStatus.ORDERED, OrderStatus.SHIPPED, OrderStatus.RECEIVED];
  let normalizedStatus = status;
  if (status === OrderStatus.PARTIALLY_SHIPPED) normalizedStatus = OrderStatus.ORDERED;
  if (status === OrderStatus.PARTIALLY_RECEIVED) normalizedStatus = OrderStatus.SHIPPED;
  const currentStepIndex = (status === OrderStatus.RETURNED || status === OrderStatus.CLAIMED) ? steps.length - 1 : steps.indexOf(normalizedStatus);
  let partialProgress = 0;
  if (status === OrderStatus.PARTIALLY_SHIPPED) partialProgress = 0.5;
  if (status === OrderStatus.PARTIALLY_RECEIVED) partialProgress = 0.5;
  let activeColor = 'bg-blue-500';
  if (status === OrderStatus.RETURNED) activeColor = 'bg-rose-500';
  else if (status === OrderStatus.CLAIMED) activeColor = 'bg-orange-500';

  const totalSteps = steps.length - 1;
  const rawProgress = (currentStepIndex + partialProgress) / totalSteps;
  const widthPercentage = Math.min(100, Math.max(0, rawProgress * 100));

  return (
    <div className="w-full px-2 mt-4 mb-6">
      <div className="relative flex items-center justify-between">
        <div className="absolute left-0 top-1.5 w-full h-1 bg-slate-100 rounded-full -z-10" />
        <div className={`absolute left-0 top-1.5 h-1 rounded-full -z-10 transition-all duration-500 ease-out ${activeColor}`} style={{ width: `${widthPercentage}%` }} />
        {steps.map((step, index) => (
            <div key={step} className="relative flex flex-col items-center">
              <div className={`w-4 h-4 rounded-full border-[3px] z-10 bg-white ${index <= currentStepIndex ? 'border-blue-500' : 'border-slate-200'}`} />
            </div>
        ))}
      </div>
    </div>
  );
};

const OrderItemList = ({ items }: { items: OrderItem[] }) => {
    if (!items || items.length === 0) return null;
    const getStatusColor = (s: OrderStatus) => {
        switch(s) {
            case OrderStatus.RECEIVED: return 'bg-green-500';
            case OrderStatus.SHIPPED: return 'bg-amber-500';
            case OrderStatus.RETURNED: return 'bg-rose-500';
            default: return 'bg-slate-300';
        }
    };
    if (items.length === 1) return <p className="text-sm text-slate-600 mb-1 line-clamp-2">{items[0].name}</p>;
    return (
        <div className="mt-2 mb-3 bg-slate-50 rounded-lg p-2 space-y-1.5 border border-slate-100 max-h-[120px] overflow-y-auto">
            {items.map((item, idx) => (
                <div key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                    <div className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${getStatusColor(item.status)}`} />
                    <span className="leading-tight">{item.name}</span>
                </div>
            ))}
        </div>
    );
};

// Item Status Modal
const ItemStatusModal = ({ isOpen, onClose, order, targetStatus, onConfirm }: any) => {
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  if (!isOpen) return null;
  const eligibleItems = order.items.map((item: any, index: number) => {
    let isEligible = false;
    if (targetStatus === OrderStatus.SHIPPED) isEligible = item.status === OrderStatus.ORDERED;
    else if (targetStatus === OrderStatus.RECEIVED) isEligible = item.status === OrderStatus.ORDERED || item.status === OrderStatus.SHIPPED || item.status === OrderStatus.PARTIALLY_SHIPPED;
    return { ...item, originalIndex: index, isEligible };
  });

  const toggleItem = (index: number) => {
    if (selectedIndices.includes(index)) setSelectedIndices(selectedIndices.filter(i => i !== index));
    else setSelectedIndices([...selectedIndices, index]);
  };
  const toggleAll = () => {
    const allEligibleIndices = eligibleItems.filter((i: any) => i.isEligible).map((i: any) => i.originalIndex);
    setSelectedIndices(selectedIndices.length === allEligibleIndices.length ? [] : allEligibleIndices);
  };
  const handleConfirm = () => {
    const newItems = [...order.items];
    selectedIndices.forEach(idx => { newItems[idx].status = targetStatus; });
    onConfirm(newItems);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden p-6">
        <h3 className="font-bold text-slate-800 mb-4">Actualización Parcial: {targetStatus}</h3>
        <div className="flex justify-end mb-2">
            <button onClick={toggleAll} className="text-xs font-semibold text-blue-600">Toggle All</button>
        </div>
        <div className="space-y-2 max-h-[300px] overflow-y-auto">
            {eligibleItems.map((item: any, idx: number) => (
              <div key={idx} onClick={() => item.isEligible && toggleItem(item.originalIndex)} className={`flex items-center gap-3 p-3 rounded-xl border ${item.isEligible ? (selectedIndices.includes(item.originalIndex) ? 'border-blue-500 bg-blue-50' : 'cursor-pointer') : 'opacity-50'}`}>
                {selectedIndices.includes(item.originalIndex) ? <CheckSquare className="w-5 h-5 text-blue-600" /> : <Square className="w-5 h-5 text-slate-300" />}
                <span className="text-sm truncate">{item.name}</span>
              </div>
            ))}
        </div>
        <div className="mt-6 flex gap-3">
             <button onClick={onClose} className="flex-1 py-2 bg-slate-100 rounded-lg">Cancelar</button>
             <button onClick={handleConfirm} disabled={selectedIndices.length === 0} className="flex-1 py-2 bg-blue-600 text-white rounded-lg">Confirmar</button>
        </div>
      </div>
    </div>
  );
};

// Stats Chart
const StatsChart = ({ orders }: { orders: Order[] }) => {
  const data = useMemo(() => {
    const grouped = orders.reduce((acc, order) => {
      const key = `${new Date(order.date).toLocaleString('es-ES', { month: 'short' })}`.toUpperCase();
      if (!acc[key]) acc[key] = { name: key, total: 0 };
      acc[key].total += order.amount;
      return acc;
    }, {} as Record<string, any>);
    return Object.values(grouped).reverse();
  }, [orders]);
  if (data.length === 0) return null;
  return (
    <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100 mb-8 h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}><XAxis dataKey="name" /><Tooltip /><Bar dataKey="total" fill="#3b82f6" /></BarChart>
        </ResponsiveContainer>
    </div>
  );
};

// Order Modal
const OrderModal = ({ isOpen, onClose, onSave, initialOrder, initialEmailText }: any) => {
  const [pasteMode, setPasteMode] = useState(!initialOrder);
  const [emailText, setEmailText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [formData, setFormData] = useState<Partial<Order>>({
    title: '', date: new Date().toISOString().split('T')[0], productName: '', items: [], storeName: '', amount: 0, status: OrderStatus.ORDERED, category: 'personal'
  });

  useEffect(() => {
    if (initialOrder) { setFormData(initialOrder); setPasteMode(false); }
    else if (initialEmailText) { setPasteMode(true); setEmailText(initialEmailText); handleAiParse(initialEmailText); }
    else { setFormData({ title: '', date: new Date().toISOString().split('T')[0], items: [], status: OrderStatus.ORDERED }); setPasteMode(true); }
  }, [initialOrder, isOpen, initialEmailText]);

  const handleAiParse = async (text: string) => {
    if (!text.trim()) return;
    setIsParsing(true);
    try {
      const result = await parseEmailWithGemini(text);
      setFormData(prev => ({ ...prev, ...result, items: result.items?.map(n => ({name: n, status: OrderStatus.ORDERED})) }));
      setPasteMode(false);
    } catch (e) { alert("Error parsing email"); } finally { setIsParsing(false); }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = (formData.productName || '').split(/\n|•/).map(l => l.trim()).filter(l => l.length > 0);
    const finalItems = lines.length > 0 ? lines.map(l => ({name: l, status: formData.status || OrderStatus.ORDERED})) : formData.items || [];
    
    onSave({ ...formData, id: initialOrder?.id || generateId(), items: finalItems, amount: Number(formData.amount) } as Order);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
        <div className="flex justify-between mb-4">
            <h2 className="text-xl font-bold">{initialOrder ? 'Editar' : 'Nuevo'}</h2>
            <button onClick={onClose}><X className="w-5 h-5" /></button>
        </div>
        {pasteMode ? (
            <div>
                <textarea className="w-full h-48 p-4 border rounded-xl mb-4" value={emailText} onChange={e => setEmailText(e.target.value)} placeholder="Pegar email..." />
                <button onClick={() => handleAiParse(emailText)} disabled={isParsing} className="bg-blue-600 text-white px-4 py-2 rounded">
                    {isParsing ? 'Analizando...' : 'Procesar IA'}
                </button>
                <button onClick={() => setPasteMode(false)} className="ml-2 text-slate-500">Manual</button>
            </div>
        ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
                <input required type="text" placeholder="Título" className="w-full p-2 border rounded" value={formData.title} onChange={e => setFormData({...formData, title: e.target.value})} />
                <textarea required placeholder="Productos (uno por línea)" className="w-full p-2 border rounded" value={formData.productName} onChange={e => setFormData({...formData, productName: e.target.value})} />
                <div className="grid grid-cols-2 gap-4">
                    <input required type="text" placeholder="Tienda" className="w-full p-2 border rounded" value={formData.storeName} onChange={e => setFormData({...formData, storeName: e.target.value})} />
                    <input required type="number" placeholder="Importe" className="w-full p-2 border rounded" value={formData.amount} onChange={e => setFormData({...formData, amount: parseFloat(e.target.value)})} />
                </div>
                <button type="submit" className="w-full bg-blue-600 text-white py-2 rounded">Guardar</button>
            </form>
        )}
      </div>
    </div>
  );
};

const OrderCard = ({ order, onEdit, onStatusUpdate, onReturn, onClaim, onDelete }: any) => {
  return (
    <div className={`bg-white rounded-2xl p-5 shadow-sm border hover:shadow-md transition-shadow relative ${order.status === OrderStatus.CLAIMED ? 'border-orange-200 bg-orange-50/30' : 'border-slate-100'}`}>
      <div className="flex justify-between items-start mb-3">
        <div className="flex items-center gap-3">
            <StoreLogo storeName={order.storeName} orderUrl={order.orderUrl} status={order.status} />
            <span className="font-bold text-sm text-slate-700">{order.storeName}</span>
        </div>
        <StatusBadge status={order.status} />
      </div>
      <h3 className="font-bold mb-1">{order.title}</h3>
      <OrderItemList items={order.items} />
      <OrderTimeline status={order.status} />
      <div className="flex justify-between text-sm mt-2 text-slate-500">
          <span>{new Date(order.date).toLocaleDateString()}</span>
          <span className="font-bold text-slate-900">{order.amount} EUR</span>
      </div>
      <div className="flex gap-2 mt-4 pt-4 border-t">
          <button onClick={() => onEdit(order)} className="px-3 py-1 bg-slate-100 rounded text-sm">Editar</button>
          {(order.status === OrderStatus.ORDERED || order.status === OrderStatus.PARTIALLY_SHIPPED) && (
              <button onClick={(e) => onStatusUpdate(e, order)} className="px-3 py-1 bg-blue-100 text-blue-700 rounded text-sm flex-1">Enviado</button>
          )}
          {(order.status === OrderStatus.SHIPPED || order.status === OrderStatus.PARTIALLY_RECEIVED) && (
              <button onClick={(e) => onStatusUpdate(e, order)} className="px-3 py-1 bg-green-100 text-green-700 rounded text-sm flex-1">Recibido</button>
          )}
          <button onClick={() => onDelete(order.id)} className="ml-auto text-red-400 hover:text-red-600"><Trash2 className="w-5 h-5" /></button>
      </div>
    </div>
  );
};

// --- APP COMPONENT ---
function App() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  
  // Item Status Logic
  const [isItemStatusModalOpen, setIsItemStatusModalOpen] = useState(false);
  const [itemStatusTargetOrder, setItemStatusTargetOrder] = useState<Order | null>(null);
  const [itemStatusTargetStatus, setItemStatusTargetStatus] = useState<OrderStatus.SHIPPED | OrderStatus.RECEIVED>(OrderStatus.SHIPPED);

  useEffect(() => { setOrders(getOrders()); }, []);

  const handleSaveOrder = useCallback((order: Order) => {
    const updated = saveOrder(order);
    setOrders(updated);
  }, []);

  const handleDelete = (id: string) => {
    if(confirm("Eliminar?")) setOrders(deleteOrder(id));
  };

  const handleQuickStatusUpdate = (e: any, order: Order) => {
    e.stopPropagation();
    let target = OrderStatus.SHIPPED;
    if (order.status === OrderStatus.SHIPPED || order.status === OrderStatus.PARTIALLY_RECEIVED || order.status === OrderStatus.PARTIALLY_SHIPPED) {
        target = OrderStatus.RECEIVED;
    }
    
    if (order.items && order.items.length > 1) {
        setItemStatusTargetOrder(order);
        setItemStatusTargetStatus(target);
        setIsItemStatusModalOpen(true);
        return;
    }
    
    const updatedItems = order.items.map(i => ({...i, status: target}));
    handleSaveOrder({ ...order, status: target, items: updatedItems, receivedDate: target === OrderStatus.RECEIVED ? new Date().toISOString() : order.receivedDate });
  };

  const handleItemStatusConfirm = (updatedItems: OrderItem[]) => {
      if (!itemStatusTargetOrder) return;
      const updatedOrder = { ...itemStatusTargetOrder, items: updatedItems };
      handleSaveOrder(updatedOrder);
      setItemStatusTargetOrder(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 max-w-7xl mx-auto">
      <VolatileWarning />
      <div className="flex justify-between items-center mb-8">
        <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2"><ShoppingBag /> TrackerAI</h1>
        <button onClick={() => { setEditingOrder(null); setIsModalOpen(true); }} className="bg-slate-900 text-white px-4 py-2 rounded-lg flex items-center gap-2"><Plus className="w-4 h-4" /> Nuevo</button>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {orders.map(order => (
            <OrderCard key={order.id} order={order} onEdit={(o: Order) => { setEditingOrder(o); setIsModalOpen(true); }} onStatusUpdate={handleQuickStatusUpdate} onDelete={handleDelete} />
        ))}
      </div>

      <OrderModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSave={handleSaveOrder} initialOrder={editingOrder} />
      
      {itemStatusTargetOrder && (
          <ItemStatusModal isOpen={isItemStatusModalOpen} onClose={() => setIsItemStatusModalOpen(false)} order={itemStatusTargetOrder} targetStatus={itemStatusTargetStatus} onConfirm={handleItemStatusConfirm} />
      )}
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(<App />);