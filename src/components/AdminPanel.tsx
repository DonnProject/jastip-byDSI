/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  TrendingUp, ShoppingBag, Users, DollarSign, Package, Trash2, RotateCcw,
  Edit3, Plus, RefreshCw, BarChart2, ShieldAlert, LogOut, Check, Search, Filter,
  Download, Eye, MessageSquare, CheckSquare, FileText, CheckCircle, ExternalLink, Calendar, Info,
  Receipt, Printer, Copy, Database, UploadCloud, Image, X
} from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend, LineChart, Line
} from 'recharts';
import { Product, Order, Testimonial, TrackingStatus, SalesStat, CategoryType, categoryLabels, statusLabels } from '../types';
import { PAYMENT_DETAILS } from '../../shared/payment';

interface AdminPanelProps {
  token: string;
  onLogout: () => void;
}

const CATEGORIES: CategoryType[] = ['Stanley', 'Gift Set', 'Limited Edition', 'Tumbler Accessories'];

const STATUS_ORDER = [
  TrackingStatus.PENDING_CONFIRMATION,
  TrackingStatus.AWAITING_APPROVAL,
  TrackingStatus.AWAITING_PAYMENT,
  TrackingStatus.PAYMENT_VERIFICATION,
  TrackingStatus.PROCESSING,
  TrackingStatus.SHIPPED,
  TrackingStatus.COMPLETED,
];

const ADMIN_TAB_LABELS = {
  dashboard: 'Dashboard',
  products: 'Koleksi Produk',
  orders: 'Reservasi Pesanan',
  testimonials: 'Ulasan Pelanggan'
};

export default function AdminPanel({ token, onLogout }: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'products' | 'orders' | 'testimonials'>('dashboard');
  
  // Data lists
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [testimonials, setTestimonials] = useState<Testimonial[]>([]);
  const [stats, setStats] = useState<SalesStat | null>(null);

  // Search & Filters
  const [orderSearch, setOrderSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<string>('All');
  const [showDeletedOnly, setShowDeletedOnly] = useState(false);
  
  // Loading states
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dbStatus, setDbStatus] = useState<{ isSupabaseEnabled: boolean } | null>(null);
  const [syncingDb, setSyncingDb] = useState(false);
  const [syncSuccessMsg, setSyncSuccessMsg] = useState<string | null>(null);

  const handleForceDbSync = () => {
    requestConfirmation(
      'Sinkronisasi Katalog Aman',
      'Sinkronisasi ini hanya menambahkan katalog bila database masih kosong. Data pesanan, ulasan, dan akun admin yang sudah ada tidak akan dihapus atau diganti.',
      async () => {
        setSyncingDb(true);
        setSyncSuccessMsg(null);
        setErrorMsg(null);

        try {
          const res = await fetch('/api/db-seed', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({}),
            credentials: 'include'
          });

          const resData = await res.json();
          if (!res.ok) {
            throw new Error(resData.error || 'Server error during synchronization.');
          }

          setSyncSuccessMsg('Sinkronisasi aman selesai. Data yang sudah ada tetap dipertahankan.');
          await loadAllData(false);
        } catch (err: any) {
          setErrorMsg(err.message || 'Gagal melakukan sinkronisasi database.');
        } finally {
          setSyncingDb(false);
        }
      },
      { confirmText: 'Ya, Sinkronkan', theme: 'rose' }
    );
  };

  // Product Modals / Forms
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  
  // Form Values
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState<CategoryType>('Stanley');
  const [pDescription, setPDescription] = useState('');
  const [pPrice, setPPrice] = useState(0);
  const [pStock, setPStock] = useState(0);
  const [pImage, setPImage] = useState('');

  // 4 Premium Power Features States
  const [receiptLightbox, setReceiptLightbox] = useState<string | null>(null);
  const [receiptLightboxOrder, setReceiptLightboxOrder] = useState<Order | null>(null);
  const [issuedTrackingLink, setIssuedTrackingLink] = useState<string | null>(null);
  
  // Detailed Status Form States (for custom notes and tracking numbers)
  const [detailedStatusOrder, setDetailedStatusOrder] = useState<Order | null>(null);
  const [dstStatus, setDstStatus] = useState<TrackingStatus>(TrackingStatus.PENDING_CONFIRMATION);
  const [dstResi, setDstResi] = useState('');
  const [dstNotes, setDstNotes] = useState('');
  const [pendingBackwardStatus, setPendingBackwardStatus] = useState<TrackingStatus | null>(null);

  // WhatsApp quick notification templates helper
  const [waModalOrder, setWaModalOrder] = useState<Order | null>(null);
  const [showInvoiceModalOrder, setShowInvoiceModalOrder] = useState<Order | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [isInIframe, setIsInIframe] = useState(false);
  const [copiedInvoice, setCopiedInvoice] = useState(false);
  const [offerOrder, setOfferOrder] = useState<Order | null>(null);
  const [offerUnitPrice, setOfferUnitPrice] = useState(0);
  const [offerQuantity, setOfferQuantity] = useState(1);
  const [offerJastipFee, setOfferJastipFee] = useState(0);
  const [offerAdditionalFee, setOfferAdditionalFee] = useState(0);
  const [offerNotes, setOfferNotes] = useState('');
  const [orderHistory, setOrderHistory] = useState<{status: TrackingStatus; updated_at: string}[]>([]);

  useEffect(() => {
    try {
      setIsInIframe(window.self !== window.top);
    } catch (e) {
      setIsInIframe(true);
    }
  }, []);

  const handleCopyInvoiceTextAdmin = () => {
    if (!showInvoiceModalOrder) return;
    const invoiceAmount = Number(showInvoiceModalOrder.final_total ?? showInvoiceModalOrder.estimated_total ?? showInvoiceModalOrder.total_price);
    const itemsText = `${showInvoiceModalOrder.product} (x${showInvoiceModalOrder.current_offer?.quantity || showInvoiceModalOrder.quantity}) - Rp ${invoiceAmount.toLocaleString('id-ID')}`;
    const paymentStatusLabel = showInvoiceModalOrder.payment_status === 'verified' ? 'LUNAS (Terverifikasi)' : showInvoiceModalOrder.status === TrackingStatus.PAYMENT_VERIFICATION ? 'MENUNGGU VERIFIKASI' : showInvoiceModalOrder.status === TrackingStatus.AWAITING_PAYMENT ? 'MENUNGGU PEMBAYARAN' : 'BELUM DITAGIHKAN';
    const txt = `📋 STRUK BELANJA JASTIP byDSI (ADMIN COPY)\n` +
                `===============================\n` +
                `Kode Pesanan: ${showInvoiceModalOrder.order_code}\n` +
                `Klien: ${showInvoiceModalOrder.customer_name}\n` +
                `Tanggal: ${new Date(showInvoiceModalOrder.created_at).toLocaleString('id-ID')}\n` +
                `Produk: ${itemsText}\n` +
                `Total: Rp ${invoiceAmount.toLocaleString('id-ID')}\n` +
                `Status Pembayaran: ${paymentStatusLabel}\n` +
                `===============================`;
    navigator.clipboard.writeText(txt);
    setCopiedInvoice(true);
    setTimeout(() => setCopiedInvoice(false), 2000);
  };

  // Drag and drop state for product image upload
  const [dragActive, setDragActive] = useState(false);

  // Custom Confirmation Dialog State
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void;
    theme?: 'rose' | 'pink' | 'emerald' | 'slate';
  } | null>(null);

  const requestConfirmation = (
    title: string,
    message: string,
    onConfirm: () => void,
    options?: { confirmText?: string; cancelText?: string; theme?: 'rose' | 'pink' | 'emerald' | 'slate' }
  ) => {
    setConfirmDialog({
      isOpen: true,
      title,
      message,
      onConfirm: () => {
        onConfirm();
        setConfirmDialog(null);
      },
      confirmText: options?.confirmText || 'Ya, Lanjutkan',
      cancelText: options?.cancelText || 'Batal',
      theme: options?.theme || 'pink'
    });
  };

  const handleCopyOrderCode = (orderId: string, code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedOrderId(orderId);
    setTimeout(() => setCopiedOrderId(null), 2500);
  };

  const handleIssueTrackingToken = (order: Order) => {
    requestConfirmation(
      'Terbitkan Ulang Token Pelacakan',
      'Token lama untuk pesanan ini akan langsung tidak berlaku. Kirim token baru hanya melalui kanal pribadi kepada pelanggan.',
      async () => {
        setErrorMsg(null);
        try {
          const res = await fetch(`/api/orders/${order.id}/tracking-token`, {
            method: 'POST',
            credentials: 'include'
          });
          const data = await readJsonSafe(res);
          if (!res.ok) throw new Error(data?.error || 'Gagal menerbitkan token pelacakan.');
          setIssuedTrackingLink(`${window.location.origin}/#track=${encodeURIComponent(data.tracking_token)}`);
        } catch (err: any) {
          setErrorMsg(err.message || 'Gagal menerbitkan token pelacakan.');
        }
      },
      { confirmText: 'Terbitkan Token Baru', theme: 'slate' }
    );
  };

  const headers = {
    'Content-Type': 'application/json'
  };

  const readJsonSafe = async (res: Response) => {
    const rawText = await res.text();
    try {
      return rawText ? JSON.parse(rawText) : null;
    } catch {
      throw new Error(`Server error (${res.status}): ${rawText.slice(0, 140) || 'Respons bukan JSON'}`);
    }
  };

  const handleOpenReceipt = async (order: Order) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/orders/${order.id}/receipt`, { credentials: 'include' });
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'Gagal membuka bukti pembayaran.');
      setReceiptLightbox(data.signed_url);
      setReceiptLightboxOrder(order);
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal membuka bukti pembayaran.');
    }
  };

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerOrder) return;
    setActionLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/orders/${offerOrder.id}/offer`, {
        method: 'POST', headers,
        body: JSON.stringify({ actual_unit_price: Number(offerUnitPrice), available_quantity: Number(offerQuantity), jastip_fee: Number(offerJastipFee), additional_fee: Number(offerAdditionalFee), notes: offerNotes }),
        credentials: 'include'
      });
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'Gagal membuat penawaran.');
      setOfferOrder(null);
      await loadAllData(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal membuat penawaran.');
    } finally { setActionLoading(false); }
  };

  const handleVerifyPayment = async (order: Order, decision: 'approve' | 'reject') => {
    const note = decision === 'reject' ? window.prompt('Alasan penolakan bukti pembayaran:')?.trim() : '';
    if (decision === 'reject' && !note) return;
    if (decision === 'approve' && !window.confirm(`Verifikasi pembayaran ${order.order_code} dan lanjutkan ke pemrosesan?`)) return;
    try {
      const res = await fetch(`/api/orders/${order.id}/payment-verification`, { method: 'POST', headers, body: JSON.stringify({ decision, note }), credentials: 'include' });
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'Gagal memproses verifikasi pembayaran.');
      await loadAllData(false);
    } catch (err: any) { setErrorMsg(err.message || 'Gagal memproses verifikasi pembayaran.'); }
  };

  const loadAllData = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    setErrorMsg(null);
    try {
      // Db Status check
      try {
        const rDbStatus = await fetch('/api/db-status', { credentials: 'include' });
        if (rDbStatus.ok) {
          const dataStatus = await readJsonSafe(rDbStatus);
          if (dataStatus) setDbStatus(dataStatus);
        }
      } catch (e) {
        console.warn('Failed to check database status:', e);
      }

      // Products
      const rProds = await fetch('/api/products', { credentials: 'include' });
      if (rProds.ok) {
        const dataProds = await readJsonSafe(rProds);
        setProducts(Array.isArray(dataProds) ? dataProds : []);
      }

      // Orders
      const rOrders = await fetch('/api/orders', { headers, credentials: 'include' });
      const dataOrders = await readJsonSafe(rOrders);
      if (!rOrders.ok) throw new Error(dataOrders?.error || 'Failed to sync orders.');
      setOrders(Array.isArray(dataOrders) ? dataOrders : []);

      // Testimonials
      const rTestis = await fetch('/api/testimonials', { credentials: 'include' });
      if (rTestis.ok) {
        const dataTestis = await readJsonSafe(rTestis);
        setTestimonials(Array.isArray(dataTestis) ? dataTestis : []);
      }

      // Stats
      const rStats = await fetch('/api/stats', { headers, credentials: 'include' });
      const dataStats = await readJsonSafe(rStats);
      if (!rStats.ok) throw new Error(dataStats?.error || 'Failed to load sales database stats.');
      setStats(dataStats);

    } catch (err: any) {
      setErrorMsg(err.message || 'Connecting failed.');
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  useEffect(() => {
    loadAllData(false);

    const interval = setInterval(() => {
      loadAllData(true);
    }, 4100); // Background poll active orders and stock levels in real-time

    return () => clearInterval(interval);
  }, [token]);

  // Product form controllers
  const handleOpenAddProduct = () => {
    setEditingProductId(null);
    setPName('');
    setPCategory('Stanley');
    setPDescription('');
    setPPrice(1150000);
    setPStock(10);
    setPImage('');
    setProductFormOpen(true);
  };

  const handleOpenEditProduct = (prod: Product) => {
    setEditingProductId(prod.id);
    setPName(prod.name);
    setPCategory(prod.category);
    setPDescription(prod.description);
    setPPrice(prod.price);
    setPStock(prod.stock);
    setPImage(prod.image);
    setProductFormOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim() || !pPrice || pStock === undefined || !pImage.trim()) {
      setErrorMsg('Mohon lengkapi semua bidang informasi produk.');
      return;
    }

    setActionLoading(true);
    setErrorMsg(null);
    try {
      const url = editingProductId ? `/api/products/${editingProductId}` : '/api/products';
      const method = editingProductId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify({
          name: pName,
          category: pCategory,
          description: pDescription,
          price: Number(pPrice),
          stock: Number(pStock),
          image: pImage,
        }),
        credentials: 'include'
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || 'Gagal menyimpan perubahan produk.');
      }

      setProductFormOpen(false);
      loadAllData(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Terjadi kesalahan sistem saat menyimpan produk.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteProduct = (id: string) => {
    requestConfirmation(
      'Hapus Produk Sourcing',
      'Apakah Anda yakin ingin menghapus produk ini secara permanen dari server cloud? Semua metrik penjualan akan dihitung ulang.',
      async () => {
        try {
          const res = await fetch(`/api/products/${id}`, {
            method: 'DELETE',
            headers,
            credentials: 'include'
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Gagal menghapus produk.');
          }
          loadAllData();
        } catch (err: any) {
          setErrorMsg(err.message);
        }
      },
      { confirmText: 'Hapus Permanen', theme: 'rose' }
    );
  };

  const handleDeleteOrder = (id: string) => {
    requestConfirmation(
      'Pindahkan Reservasi ke Tong Sampah',
      'Apakah Anda yakin ingin memindahkan data reservasi pesanan ini ke Tong Sampah?',
      async () => {
        try {
          const res = await fetch(`/api/orders/${id}`, {
            method: 'DELETE',
            headers,
            credentials: 'include'
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Gagal menghapus data pesanan.');
          }
          loadAllData();
        } catch (err: any) {
          setErrorMsg(err.message);
        }
      },
      { confirmText: 'Pindahkan ke Sampah', theme: 'rose' }
    );
  };

  const handleDeleteOrderPermanently = (id: string) => {
    requestConfirmation(
      'Hapus Reservasi Secara Permanen',
      'Apakah Anda yakin ingin menghapus reservasi pesanan ini secara permanen dari database cloud? Tindakan ini tidak bisa dibatalkan atau dipulihkan kembali.',
      async () => {
        try {
          const res = await fetch(`/api/orders/${id}/permanent`, {
            method: 'DELETE',
            headers,
            credentials: 'include'
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Gagal menghapus data pesanan secara permanen.');
          }
          loadAllData();
        } catch (err: any) {
          setErrorMsg(err.message);
        }
      },
      { confirmText: 'Ya, Hapus Permanen', theme: 'rose' }
    );
  };

  const handleRestoreOrder = (id: string) => {
    requestConfirmation(
      'Pulihkan Reservasi Pesanan',
      'Apakah Anda yakin ingin mengembalikan/memulihkan data reservasi pesanan ini ke daftar aktif?',
      async () => {
        try {
          const res = await fetch(`/api/orders/${id}/restore`, {
            method: 'POST',
            headers,
            credentials: 'include'
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Gagal mengembalikan data pesanan.');
          }
          loadAllData();
        } catch (err: any) {
          setErrorMsg(err.message);
        }
      },
      { confirmText: 'Pulihkan Sekarang', theme: 'pink' }
    );
  };

  const handleUpdateOrderStatus = async (orderId: string, status: TrackingStatus) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ status }),
        credentials: 'include'
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal memperbarui status pelacakan pesanan.');
      }
      loadAllData(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memperbarui status pesanan.');
    }
  };

  const handleUpdateOrderStatusDetailed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailedStatusOrder) return;
    
    setActionLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/orders/${detailedStatusOrder.id}/status`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          status: dstStatus,
          resi_number: dstResi,
          admin_notes: dstNotes
        }),
        credentials: 'include'
      });
      
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal memperbarui alur pelacakan detail.');
      }
      
      setDetailedStatusOrder(null);
      loadAllData(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setActionLoading(false);
    }
  };

  const openDetailedStatusModal = async (ord: Order) => {
    setDetailedStatusOrder(ord);
    setDstStatus(ord.status);
    setDstResi(ord.resi_number || '');
    setDstNotes(ord.admin_notes || '');
    try {
      const response = await fetch(`/api/orders/${ord.id}/history`, { credentials: 'include' });
      const history = await readJsonSafe(response);
      if (!response.ok) throw new Error(history?.error || 'Riwayat order gagal dimuat.');
      setOrderHistory(Array.isArray(history) ? history : []);
    } catch (err: any) {
      setOrderHistory([]);
      setErrorMsg(err.message || 'Riwayat order gagal dimuat.');
    }
  };

  const exportOrdersToCSV = () => {
    const listToExport = filteredOrders;
    if (listToExport.length === 0) {
      setErrorMsg("Tidak ada data pesanan untuk diekspor sesuai filter saat ini.");
      return;
    }
    
    const headers = [
      "ID Pesanan", "Kode Pesanan", "Nama Klien", "WhatsApp", 
      "Produk Tumbler", "Jumlah", "Catatan Klien", 
      "Total Pembayaran (Rp)", "Status Pelacakan", "No Resi Domestik", 
      "Pesan Sourcing Admin", "Bukti Transfer Terlampir", "Tanggal Pemesanan"
    ];
    
    const rows = listToExport.map(o => [
      o.id,
      o.order_code,
      `"${o.customer_name.replace(/"/g, '""')}"`,
      `"+${o.whatsapp}"`, // safe phone formatting in Excel
      `"${o.product.replace(/"/g, '""')}"`,
      o.quantity,
      o.notes ? `"${o.notes.replace(/"/g, '""')}"` : "",
      o.total_price,
      `"${(statusLabels[o.status] || o.status).replace(/"/g, '""')}"`,
      o.resi_number ? `"${o.resi_number.replace(/"/g, '""')}"` : "",
      o.admin_notes ? `"${o.admin_notes.replace(/"/g, '""')}"` : "",
      o.payment_receipt ? "Terlampir" : "Belum Ada",
      new Date(o.created_at).toLocaleString('id-ID')
    ]);
    
    // Add BOM for Indonesian and system-wide Excel flawless characters support
    const csvString = "\uFEFF" + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Laporan_Jastip_byDSI_SourcingHub_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDeleteTestimonial = (id: string) => {
    requestConfirmation(
      'Hapus Ulasan Testimoni',
      'Apakah Anda yakin ingin menghapus ulasan testimoni klien ini secara permanen dari server cloud?',
      async () => {
        try {
          const res = await fetch(`/api/testimonials/${id}`, {
            method: 'DELETE',
            headers,
            credentials: 'include'
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'Gagal menghapus ulasan testimoni.');
          }
          loadAllData();
        } catch (err: any) {
          setErrorMsg(err.message);
        }
      },
      { confirmText: 'Ya, Hapus', theme: 'rose' }
    );
  };

  // Filter orders
  const filteredOrders = orders.filter((o) => {
    const isDeletedMatch = showDeletedOnly ? !!o.is_deleted : !o.is_deleted;
    const term = orderSearch.toLowerCase();
    const matchesSearch = o.customer_name.toLowerCase().includes(term) || 
                          o.order_code.toLowerCase().includes(term) ||
                          (o.product || '').toLowerCase().includes(term);
    const matchesStatus = orderFilter === 'All' || o.status === orderFilter;
    return isDeletedMatch && matchesSearch && matchesStatus;
  });

  const COLORS = ['#FF80DF', '#FFB3EC', '#E60099', '#FF99D8', '#CCCCCC'];

  return (
    <div className="w-full max-w-7xl mx-auto px-4 py-8 animate-fade-in">
      
      {/* Top Admin Navigation Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-pink-100 pb-5 mb-8 gap-4">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/image_f0a0d6f4.png"
            alt="Jastip byDSI Logo"
            className="w-12 h-12 rounded-xl object-cover border border-pink-200/70 shadow-xs shrink-0"
          />
          <div>
            <span className="text-[10px] tracking-widest font-extrabold text-pink-400 uppercase">Panel Manajemen Jastip byDSI</span>
            <h2 className="text-2xl font-semibold tracking-wide text-slate-800">Markas Pusat Kurasi</h2>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            id="admin-sync-btn"
            onClick={() => loadAllData(false)}
            title="Sinkronisasi Database"
            className="p-3 bg-white border border-slate-100 rounded-xl hover:bg-slate-50 text-slate-500 transition-all cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            id="admin-logout-btn"
            onClick={onLogout}
            className="flex items-center gap-1.5 px-4 py-3 bg-pink-100/30 text-pink-500 border border-pink-200/40 rounded-xl hover:bg-pink-500 hover:text-white transition-all text-xs font-semibold uppercase tracking-wider cursor-pointer shadow-xs"
          >
            <LogOut className="w-4 h-4" /> Keluar
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 text-red-600 border border-red-100 rounded-2xl p-5 mb-8 text-sm flex gap-3 items-center justify-between">
          <div className="flex gap-3 items-center">
            <ShieldAlert className="w-5 h-5 text-red-500 shrink-0" />
            <div>
              <p className="font-semibold">Pemberitahuan Sistem</p>
              <p className="text-xs text-red-500 mt-1">{errorMsg}</p>
            </div>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-400 hover:text-red-600 p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}



      {/* Admin Subtabs Menu */}
      <div className="flex gap-2 p-1.5 bg-slate-50 rounded-2xl mb-8 border border-slate-100 max-w-md overflow-x-auto scrollbar-hide">
        {(['dashboard', 'products', 'orders', 'testimonials'] as const).map((tab) => (
          <button
            id={`admin-tab-${tab}`}
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-xs uppercase tracking-wider font-bold rounded-xl transition-all cursor-pointer whitespace-nowrap ${activeTab === tab ? 'bg-white text-slate-800 shadow-sm border border-slate-200/30' : 'text-slate-400 hover:text-slate-700'}`}
          >
            {ADMIN_TAB_LABELS[tab]}
          </button>
        ))}
      </div>

      {loading ? (
        activeTab === 'dashboard' ? (
          <div className="space-y-8 animate-pulse">
            {/* Skeletons for core metric cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-slate-50 border border-slate-100 rounded-2xl p-6 h-36 flex flex-col justify-between">
                  <div>
                    <div className="h-2.5 w-1/3 bg-slate-200 rounded"></div>
                    <div className="h-6 w-2/3 bg-slate-300 rounded mt-3"></div>
                  </div>
                  <div className="h-3 w-3/4 bg-slate-200 rounded mt-4"></div>
                </div>
              ))}
            </div>
            {/* Skeletons for status counters */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="bg-slate-50 border border-slate-100 rounded-xl p-4 h-20 flex items-center justify-between">
                  <div className="space-y-2 flex-1">
                    <div className="h-2 w-1/2 bg-slate-200 rounded"></div>
                    <div className="h-4 w-1/3 bg-slate-300 rounded"></div>
                  </div>
                  <div className="w-8 h-8 bg-slate-200 rounded-lg"></div>
                </div>
              ))}
            </div>
            {/* Skeletons for charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <div className="bg-slate-50 border border-slate-100 rounded-2xl p-6 h-80"></div>
              <div className="bg-slate-50 border border-slate-100 rounded-2xl p-6 h-80"></div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-24">
            <div className="w-8 h-8 border-2 border-pink-300 border-t-transparent rounded-full animate-spin mb-4"></div>
            <p className="text-xs font-light text-slate-400 tracking-wider">Menyelaraskan data butik... mohon tunggu sebentar</p>
          </div>
        )
      ) : (
        <>
          {/* TAB 1: DASHBOARD ANALYTICS */}
          {activeTab === 'dashboard' && stats && (
            <div className="space-y-8 animate-fade-in">
              
              {/* First Tier: Core Financials & Orders (3 Cards) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                
                {/* CARD 1: Total Omzet */}
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-all duration-300">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-pink-50/10 rounded-full translate-x-12 -translate-y-12 transition-all group-hover:scale-110 duration-300"></div>
                  <div className="flex justify-between items-start z-10">
                    <div className="space-y-2">
                      <p className="text-[10px] tracking-widest font-extrabold uppercase text-slate-400">Total Omzet (Kotor)</p>
                      <h4 className="text-3xl font-black text-slate-800 tracking-tight">
                        Rp {stats.totalRevenue.toLocaleString('id-ID')}
                      </h4>
                    </div>
                    <div className="p-3.5 bg-pink-50 rounded-2xl text-pink-500 shadow-xs">
                      <DollarSign className="w-5 h-5" />
                    </div>
                  </div>
                  
                  {(() => {
                    const revenueGrowth = stats.previousMonthRevenue > 0
                      ? ((stats.currentMonthRevenue - stats.previousMonthRevenue) / stats.previousMonthRevenue) * 100
                      : stats.currentMonthRevenue > 0 ? 100 : 0;
                    return (
                      <div className="mt-5 pt-4 border-t border-slate-50 flex items-center justify-between text-xs z-10">
                        <div className="text-slate-500">
                          Bulan berjalan: <span className="font-bold text-slate-700">Rp {stats.currentMonthRevenue.toLocaleString('id-ID')}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          {revenueGrowth > 0 ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-600">
                              ▲ {Math.round(revenueGrowth)}%
                            </span>
                          ) : revenueGrowth < 0 ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-600">
                              ▼ {Math.abs(Math.round(revenueGrowth))}%
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-50 text-slate-500">
                              0%
                            </span>
                          )}
                          <span className="text-[9px] text-slate-400">vs bulan lalu</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* CARD 2: Total Reservasi Pesanan */}
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-all duration-300">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-50/10 rounded-full translate-x-12 -translate-y-12 transition-all group-hover:scale-110 duration-300"></div>
                  <div className="flex justify-between items-start z-10">
                    <div className="space-y-2">
                      <p className="text-[10px] tracking-widest font-extrabold uppercase text-slate-400">Total Reservasi Pesanan</p>
                      <h4 className="text-3xl font-black text-slate-800 tracking-tight">
                        {stats.totalOrders} <span className="text-sm font-semibold text-slate-400">Unit</span>
                      </h4>
                    </div>
                    <div className="p-3.5 bg-indigo-50 rounded-2xl text-indigo-500 shadow-xs">
                      <ShoppingBag className="w-5 h-5" />
                    </div>
                  </div>
                  
                  {(() => {
                    const ordersGrowth = stats.previousMonthOrders > 0
                      ? ((stats.currentMonthOrders - stats.previousMonthOrders) / stats.previousMonthOrders) * 100
                      : stats.currentMonthOrders > 0 ? 100 : 0;
                    return (
                      <div className="mt-5 pt-4 border-t border-slate-50 flex items-center justify-between text-xs z-10">
                        <div className="text-slate-500">
                          Bulan berjalan: <span className="font-bold text-slate-700">{stats.currentMonthOrders} unit</span>
                        </div>
                        <div className="flex items-center gap-1">
                          {ordersGrowth > 0 ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-600">
                              ▲ {Math.round(ordersGrowth)}%
                            </span>
                          ) : ordersGrowth < 0 ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-600">
                              ▼ {Math.abs(Math.round(ordersGrowth))}%
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-50 text-slate-500">
                              0%
                            </span>
                          )}
                          <span className="text-[9px] text-slate-400">vs bulan lalu</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* CARD 3: Rata-rata Nilai Pesanan (AOV) */}
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-all duration-300">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-teal-50/10 rounded-full translate-x-12 -translate-y-12 transition-all group-hover:scale-110 duration-300"></div>
                  <div className="flex justify-between items-start z-10">
                    <div className="space-y-2">
                      <p className="text-[10px] tracking-widest font-extrabold uppercase text-slate-400">Rata-rata Nilai Pesanan (AOV)</p>
                      <h4 className="text-3xl font-black text-slate-800 tracking-tight">
                        Rp {(stats.totalOrders > 0 ? Math.round(stats.totalRevenue / stats.totalOrders) : 0).toLocaleString('id-ID')}
                      </h4>
                    </div>
                    <div className="p-3.5 bg-teal-50 rounded-2xl text-teal-600 shadow-xs">
                      <TrendingUp className="w-5 h-5" />
                    </div>
                  </div>
                  
                  <div className="mt-5 pt-4 border-t border-slate-50 flex items-center justify-between text-xs z-10 text-slate-400 leading-relaxed">
                    <span>Diperoleh dari total omzet dibagi jumlah reservasi valid.</span>
                  </div>
                </div>

              </div>

              {/* Second Tier: Status counters */}
              <div className="space-y-3">
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Status Alur Reservasi</p>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  
                  {/* Menunggu Pembayaran */}
                  <div className="bg-white border border-pink-50/70 rounded-xl p-4 shadow-2xs flex items-center justify-between hover:shadow-xs transition-all duration-200">
                    <div className="space-y-1">
                      <p className="text-[9px] font-extrabold uppercase tracking-wider text-amber-600">Permintaan & Persetujuan</p>
                      <h5 className="text-xl font-extrabold text-slate-800">
                        {(stats.ordersByStatus.pending_confirmation || 0) + (stats.ordersByStatus.awaiting_approval || 0) + (stats.ordersByStatus.awaiting_payment || 0)} <span className="text-xs font-medium text-slate-400">unit</span>
                      </h5>
                    </div>
                    <div className="p-2 bg-amber-50 text-amber-600 rounded-lg">
                      <Info className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Diproses */}
                  <div className="bg-white border border-pink-50/70 rounded-xl p-4 shadow-2xs flex items-center justify-between hover:shadow-xs transition-all duration-200">
                    <div className="space-y-1">
                      <p className="text-[9px] font-extrabold uppercase tracking-wider text-indigo-600">Verifikasi & Diproses</p>
                      <h5 className="text-xl font-extrabold text-slate-800">
                        {((stats.ordersByStatus.payment_verification || 0) + (stats.ordersByStatus.processing || 0))} <span className="text-xs font-medium text-slate-400">unit</span>
                      </h5>
                    </div>
                    <div className="p-2 bg-indigo-50 text-indigo-500 rounded-lg">
                      <Package className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Dikirim */}
                  <div className="bg-white border border-pink-50/70 rounded-xl p-4 shadow-2xs flex items-center justify-between hover:shadow-xs transition-all duration-200">
                    <div className="space-y-1">
                      <p className="text-[9px] font-extrabold uppercase tracking-wider text-blue-600">Sedang Dikirim</p>
                      <h5 className="text-xl font-extrabold text-slate-800">
                        {stats.ordersByStatus.shipped || 0} <span className="text-xs font-medium text-slate-400">unit</span>
                      </h5>
                    </div>
                    <div className="p-2 bg-blue-50 text-blue-500 rounded-lg">
                      <ExternalLink className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Selesai */}
                  <div className="bg-white border border-pink-50/70 rounded-xl p-4 shadow-2xs flex items-center justify-between hover:shadow-xs transition-all duration-200">
                    <div className="space-y-1">
                      <p className="text-[9px] font-extrabold uppercase tracking-wider text-emerald-600">Selesai / Diterima</p>
                      <h5 className="text-xl font-extrabold text-slate-800">
                        {stats.ordersByStatus.completed || 0} <span className="text-xs font-medium text-slate-400">unit</span>
                      </h5>
                    </div>
                    <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
                      <CheckCircle className="w-4 h-4" />
                    </div>
                  </div>

                </div>
              </div>

              {/* Bento Grid: Charts visualizations */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                
                {/* Chart 1: Tren Omset Bulanan */}
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm">
                  <h4 className="text-xs font-extrabold tracking-widest uppercase text-slate-800 mb-6 flex items-center gap-2">
                    <BarChart2 className="w-4 h-4 text-pink-400" /> Tren Omset Bulanan (Omset)
                  </h4>
                  {stats.monthlyOrders.length === 0 ? (
                    <div className="h-64 flex items-center justify-center text-slate-300 text-xs">
                      Belum ada tren penjualan untuk bulan ini.
                    </div>
                  ) : (
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={stats.monthlyOrders} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis dataKey="month" tick={{ fontSize: 10 }} stroke="#94a3b8" />
                          <YAxis tick={{ fontSize: 10 }} stroke="#94a3b8" />
                          <Tooltip 
                            formatter={(value: any) => [`Rp ${value.toLocaleString('id-ID')}`, 'Pendapatan']}
                            labelStyle={{ fontSize: 11, fontWeight: 'bold' }}
                            contentStyle={{ fontSize: 11, borderRadius: '8px', border: '1px solid #fbcfe8' }}
                          />
                          <Bar dataKey="revenue" fill="#FF80DF" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                {/* Chart 2: Tren Reservasi Harian (30 Hari Terakhir) */}
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm">
                  <h4 className="text-xs font-extrabold tracking-widest uppercase text-slate-800 mb-6 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-indigo-400" /> Tren Reservasi Harian (30 Hari Terakhir)
                  </h4>
                  {stats.dailyOrders30d.length === 0 ? (
                    <div className="h-64 flex items-center justify-center text-slate-300 text-xs">
                      Belum ada data transaksi harian.
                    </div>
                  ) : (
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={stats.dailyOrders30d} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis 
                            dataKey="date" 
                            tick={{ fontSize: 8 }} 
                            stroke="#94a3b8" 
                            tickFormatter={(val: string) => {
                              try {
                                const d = new Date(val);
                                return `${d.getDate()}/${d.getMonth() + 1}`;
                              } catch (e) {
                                return val;
                              }
                            }}
                          />
                          <YAxis yAxisId="left" tick={{ fontSize: 9 }} stroke="#FF80DF" />
                          <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 9 }} stroke="#6366f1" />
                          <Tooltip 
                            formatter={(value: any, name: string) => {
                              if (name === "revenue") return [`Rp ${value.toLocaleString('id-ID')}`, 'Omset'];
                              return [`${value} Unit`, 'Reservasi'];
                            }}
                            labelStyle={{ fontSize: 11, fontWeight: 'bold' }}
                            contentStyle={{ fontSize: 11, borderRadius: '8px', border: '1px solid #fbcfe8' }}
                          />
                          <Line yAxisId="left" type="monotone" dataKey="revenue" stroke="#FF80DF" strokeWidth={2.5} activeDot={{ r: 6 }} dot={{ r: 2 }} />
                          <Line yAxisId="right" type="monotone" dataKey="ordersCount" stroke="#6366f1" strokeWidth={2} dot={{ r: 2 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                {/* Chart 3: Proporsi Kategori Jastip */}
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
                  <div>
                    <h4 className="text-xs font-extrabold tracking-widest uppercase text-slate-800 mb-6 flex items-center gap-2">
                      <Package className="w-4 h-4 text-pink-400" /> Proporsi Kategori Jastip
                    </h4>
                    {stats.categoryDistribution.length === 0 ? (
                      <div className="h-48 flex items-center justify-center text-slate-300 text-xs text-center">
                        Belum ada distribusi minat produk.
                      </div>
                    ) : (
                      <div className="h-64 w-full flex justify-center items-center">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={stats.categoryDistribution}
                              cx="50%"
                              cy="50%"
                              innerRadius={55}
                              outerRadius={75}
                              paddingAngle={4}
                              dataKey="count"
                              nameKey="category"
                            >
                              {stats.categoryDistribution.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                              ))}
                            </Pie>
                            <Tooltip formatter={(value: any, name: any) => [`${value} Unit`, categoryLabels[name as CategoryType] || name]} />
                            <Legend formatter={(value: any) => categoryLabels[value as CategoryType] || value} wrapperStyle={{ fontSize: 9 }} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </div>

                {/* Chart 4: Produk Terpopuler */}
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm">
                  <h4 className="text-xs font-extrabold tracking-widest uppercase text-slate-800 mb-6 flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-pink-400" /> Produk Terpopuler (Unit Reservasi)
                  </h4>
                  {stats.popularProducts.length === 0 ? (
                    <div className="h-64 flex items-center justify-center text-slate-300 text-xs">
                      Belum ada data produk populer.
                    </div>
                  ) : (
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={stats.popularProducts} layout="vertical" margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis type="number" tick={{ fontSize: 10 }} stroke="#94a3b8" />
                          <YAxis 
                            type="category" 
                            dataKey="name" 
                            tick={{ fontSize: 8 }} 
                            stroke="#94a3b8" 
                            width={90}
                            tickFormatter={(text: string) => text.length > 15 ? text.substring(0, 15) + '...' : text}
                          />
                          <Tooltip 
                            formatter={(value: any, name: string) => {
                              if (name === "salesCount") return [`${value} Unit`, 'Terjual'];
                              return [`Rp ${value.toLocaleString('id-ID')}`, 'Revenue'];
                            }}
                            labelStyle={{ fontSize: 10, fontWeight: 'bold' }}
                            contentStyle={{ fontSize: 11, borderRadius: '8px', border: '1px solid #fbcfe8' }}
                          />
                          <Bar dataKey="salesCount" fill="#FFB3EC" radius={[0, 4, 4, 0]} barSize={15} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

              </div>

              {/* Popular Products Curation Table */}
              <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm">
                <h4 className="text-xs font-extrabold tracking-widest uppercase text-slate-800 mb-4">Produk Paling Banyak Dipesan</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-pink-100 text-[10px] uppercase tracking-widest text-slate-400">
                        <th className="py-3 font-semibold">Nama Produk</th>
                        <th className="py-3 font-semibold text-center">Unit Direservasi</th>
                        <th className="py-3 font-semibold text-right">Omset Kotor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50 text-xs">
                      {stats.popularProducts.map((p, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/20">
                          <td className="py-4.5 font-medium text-slate-700">{p.name}</td>
                          <td className="py-4.5 text-center font-bold text-slate-800">{p.salesCount} unit</td>
                          <td className="py-4.5 text-right font-bold text-rose-500">
                            Rp {p.revenue.toLocaleString('id-ID')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Sistem Cloud & Sinkronisasi Database */}
              <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-pink-50 pb-4 mb-4">
                  <div>
                    <h4 className="text-sm font-bold tracking-widest uppercase text-slate-800 flex items-center gap-1.5">
                      <Database className="w-4 h-4 text-pink-400 shrink-0" /> Sistem Cloud & Sinkronisasi Database
                    </h4>
                    <p className="text-xs text-slate-400 mt-1">
                      Kelola katalog yang tersimpan di basis data Supabase.
                    </p>
                  </div>
                  <div>
                    <span className={`px-3 py-1 rounded-full text-[10px] uppercase tracking-wider font-bold inline-block ${
                      dbStatus?.isSupabaseEnabled
                        ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                        : 'bg-amber-50 text-amber-600 border border-amber-100'
                    }`}>
                      {dbStatus 
                        ? (dbStatus.isSupabaseEnabled ? 'Supabase Cloud Aktif' : 'Database Tidak Tersedia')
                        : 'Mendapatkan status...'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                  <div className="space-y-4 text-xs text-slate-500 leading-relaxed font-light">
                    <p>
                      Ketika pertama kali meluncurkan web jastip yang sudah dideploy ke server produksi (seperti Cloud Run, Vercel, dll.), basis data cloud mungkin dalam kondisi kosong atau berisi data lama.
                    </p>
                    <p>
                      Sinkronisasi katalog hanya menambahkan katalog default bila database belum memiliki produk. Data pesanan, ulasan, dan akun admin yang sudah ada tidak dihapus atau diganti.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-pink-50 bg-pink-100/10 flex flex-col justify-between h-full space-y-4">
                    <div>
                      <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Aksi Penyelarasan Sistem</h5>
                      <p className="text-[11px] text-slate-500 leading-normal font-light">
                        Menambahkan katalog awal hanya bila katalog database masih kosong; tidak mereset data yang ada.
                      </p>
                    </div>

                    {syncSuccessMsg && (
                      <div className="bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-lg p-3 text-xs font-medium">
                        {syncSuccessMsg}
                      </div>
                    )}

                    <button
                      id="admin-force-sync-db-btn"
                      onClick={handleForceDbSync}
                      disabled={syncingDb}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-slate-800 hover:bg-slate-900 font-bold tracking-wider text-xs uppercase text-white rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {syncingDb ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                          Menyelaraskan Sistem Cloud...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-3.5 h-3.5" />
                          Paksa Sinkronisasi Catalog
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PRODUCT CATALOG MANAGEMENT */}
          {activeTab === 'products' && (
            <div className="space-y-6 animate-fade-in">
              <div className="flex justify-between items-center sm:gap-2">
                <h3 className="text-base font-semibold text-slate-800">Katalog Produk Aktif ({products.length})</h3>
                <button
                  id="admin-add-product-btn"
                  onClick={handleOpenAddProduct}
                  className="bg-pink-400 hover:bg-pink-500 text-white rounded-xl px-4 py-3 text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Tambah Produk Baru
                </button>
              </div>

              {/* Product Form Modal (overlay like) */}
              {productFormOpen && (
                <div className="bg-pink-50/30 border border-pink-100 p-6 rounded-2xl max-w-2xl animate-fade-in shadow-inner space-y-4">
                  <h4 className="text-sm font-bold tracking-widest uppercase text-slate-800 border-b border-pink-100 pb-2">
                    {editingProductId ? 'Ubah Informasi Produk' : 'Tambah Produk Baru'}
                  </h4>

                  <form onSubmit={handleSaveProduct} className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div className="space-y-4">
                      <div>
                        <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Nama Produk</label>
                        <input
                          id="admin-p-name"
                          type="text"
                          required
                          placeholder="Stanley Peach Horizon 40oz"
                          className="w-full bg-white border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                          value={pName}
                          onChange={(e) => setPName(e.target.value)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Kategori</label>
                          <select
                            id="admin-p-category"
                            className="w-full bg-white border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                            value={pCategory}
                            onChange={(e) => setPCategory(e.target.value as CategoryType)}
                          >
                            {CATEGORIES.map(c => <option key={c} value={c}>{categoryLabels[c] || c}</option>)}
                          </select>
                        </div>

                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Harga (IDR)</label>
                          <input
                            id="admin-p-price"
                            type="number"
                            required
                            min={0}
                            className="w-full bg-white border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                            value={pPrice}
                            onChange={(e) => setPPrice(Number(e.target.value))}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Kuota Slot Pre-Order</label>
                          <input
                            id="admin-p-stock"
                            type="number"
                            required
                            min={0}
                            className="w-full bg-white border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                            value={pStock}
                            onChange={(e) => setPStock(Number(e.target.value))}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Status Ketersediaan</label>
                          <div className="p-3 text-xs bg-slate-50 border border-slate-100 rounded-xl text-slate-500 text-center font-bold">
                            {pStock === 0 ? 'HABIS TERJUAL' : 'OPEN PRE-ORDER'}
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">URL Sumber Gambar</label>
                        <input
                          id="admin-p-image"
                          type="text"
                          required
                          placeholder="https://images.unsplash.com/..."
                          className="w-full bg-white border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                          value={pImage}
                          onChange={(e) => setPImage(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      {/* Image Upload/URL area */}
                      <div>
                        <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">
                          Gambar Produk (File / URL)
                        </label>
                        
                        {/* Drag and Drop Box or Active Preview */}
                        {pImage ? (
                          <div className="relative border border-pink-100 rounded-2xl overflow-hidden bg-white group shadow-xs">
                            <img 
                              src={pImage} 
                              alt="Pratinjau Produk" 
                              className="w-full h-36 object-cover" 
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1594540453716-1681283e9fe7?auto=format&fit=crop&q=80&w=300';
                              }}
                            />
                            <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                              {/* Remove image button */}
                              <button
                                type="button"
                                onClick={() => setPImage('')}
                                className="p-2 bg-white/90 hover:bg-white text-rose-600 rounded-full shadow-lg transition-transform hover:scale-105 cursor-pointer"
                                title="Hapus Gambar"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="absolute bottom-2 left-2 bg-slate-900/60 backdrop-blur-xs text-[9px] text-white px-2 py-0.5 rounded font-mono">
                              {pImage.startsWith('data:') ? '📌 FILE LOKAL' : '🌐 URL EKSTERNAL'}
                            </div>
                          </div>
                        ) : (
                          <div
                            onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
                            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                            onDragLeave={(e) => { e.preventDefault(); setDragActive(false); }}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDragActive(false);
                              if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                                const file = e.dataTransfer.files[0];
                                const reader = new FileReader();
                                reader.onloadend = () => {
                                  if (typeof reader.result === 'string') setPImage(reader.result);
                                };
                                reader.readAsDataURL(file);
                              }
                            }}
                            className={`border-2 border-dashed rounded-2xl p-5 text-center transition-all duration-200 cursor-pointer ${
                              dragActive 
                                ? 'border-pink-400 bg-pink-50/40' 
                                : 'border-slate-200 bg-white hover:bg-slate-50/50'
                            }`}
                            onClick={() => document.getElementById('product-image-uploader')?.click()}
                          >
                            <input
                              id="product-image-uploader"
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    if (typeof reader.result === 'string') setPImage(reader.result);
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                            />
                            <div className="flex flex-col items-center gap-2">
                              <div className="p-2.5 bg-pink-50 rounded-full text-pink-500">
                                <UploadCloud className="w-5 h-5 animate-pulse" />
                              </div>
                              <span className="text-[11px] font-bold text-slate-700">Tarik gambar ke sini atau klik untuk pilih file</span>
                              <span className="text-[9px] text-slate-400 font-light">Format JPG/PNG/WEBP (File hasil unduhan Anda)</span>
                            </div>
                          </div>
                        )}

                        {/* Traditional URL Paste field as fallback */}
                        <div className="mt-2.5">
                          <label className="text-[9px] text-slate-400 block mb-1 font-semibold tracking-wide">Atau masukkan URL Gambar jika sudah ter-host:</label>
                          <input
                            id="admin-p-image"
                            type="text"
                            placeholder="https://images.unsplash.com/example.jpg"
                            className="w-full bg-white border border-slate-100 text-[11px] rounded-xl p-2.5 text-slate-700"
                            value={pImage.startsWith('data:') ? '' : pImage}
                            onChange={(e) => setPImage(e.target.value)}
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Deskripsi & Cerita Produk</label>
                        <textarea
                          id="admin-p-description"
                          rows={3}
                          placeholder="Tulis deskripsi mewah dan cerita estetik mengenai produk tumbler ini..."
                          className="w-full bg-white border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                          value={pDescription}
                          onChange={(e) => setPDescription(e.target.value)}
                        />
                      </div>

                      <div className="flex gap-2 justify-end pt-2">
                        <button
                          id="admin-p-cancel"
                          type="button"
                          onClick={() => setProductFormOpen(false)}
                          className="px-4 py-2 hover:text-slate-700 text-xs uppercase font-extrabold text-slate-400 transition-all cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          id="admin-p-submit"
                          type="submit"
                          disabled={actionLoading}
                          className="px-6 py-2.5 bg-gradient-to-r from-pink-400 to-pink-500 text-white text-xs font-semibold tracking-wider uppercase rounded-xl shadow cursor-pointer"
                        >
                          {actionLoading ? 'Menyimpan...' : 'Simpan Produk'}
                        </button>
                      </div>
                    </div>
                  </form>
                </div>
              )}

              {/* Products Table */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.map((p) => (
                  <div
                    key={p.id}
                    className="bg-white border border-pink-50 rounded-2xl overflow-hidden shadow-xs hover:border-pink-100 hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    <div className="flex gap-4 p-4">
                      <div className="w-20 h-20 bg-slate-50 rounded-xl overflow-hidden shrink-0 border border-slate-100">
                        <img src={p.image} alt={p.name} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-[8px] uppercase tracking-widest bg-pink-50 text-pink-500 px-2 py-0.5 rounded-full font-extrabold border border-pink-100/30">
                          {categoryLabels[p.category] || p.category}
                        </span>
                        <h4 className="font-bold text-sm text-slate-800 tracking-wide mt-1 truncate">{p.name}</h4>
                        <p className="text-[10px] text-slate-400 font-mono mt-0.5">ID: {p.id}</p>
                        <p className="font-bold text-xs text-rose-500 mt-2">
                          Rp {p.price.toLocaleString('id-ID')}
                        </p>
                      </div>
                    </div>

                    <div className="px-4 pb-4 flex justify-between items-center border-t border-slate-50 pt-3">
                      <span className="text-xs text-slate-400 font-light">
                        Sisa Slot: <span className="font-bold text-slate-700">{p.stock} buah</span>
                      </span>
                      <div className="flex gap-1">
                        <button
                          id={`edit-prod-${p.id}`}
                          onClick={() => handleOpenEditProduct(p)}
                          className="p-2 border border-slate-100 hover:border-pink-200 text-slate-500 hover:text-pink-500 rounded-lg bg-slate-50/50 hover:bg-white cursor-pointer transition-all"
                          title="Ubah detail produk"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          id={`del-prod-${p.id}`}
                          onClick={() => handleDeleteProduct(p.id)}
                          className="p-2 border border-slate-100 hover:border-red-200 text-slate-500 hover:text-red-500 rounded-lg bg-slate-50/50 hover:bg-white cursor-pointer transition-all"
                          title="Hapus produk"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: CUSTOMER ORDER ENTRIES */}
          {activeTab === 'orders' && (
            <div className="space-y-6 animate-fade-in">
              {/* Order Filtering Search Utilities */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-pink-50 p-4 rounded-xl shadow-xs">
                
                <div className="relative flex-1 md:max-w-md">
                  <input
                    id="admin-order-search"
                    type="text"
                    placeholder="Cari berdasarkan nama klien, kode, nama tumbler..."
                    className="w-full pl-10 pr-4 py-2 text-xs bg-slate-50 border border-slate-100 rounded-xl focus:outline-none"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                  />
                  <Search className="absolute left-3.5 top-2.5 w-3.5 h-3.5 text-slate-300" />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400 font-light whitespace-nowrap">Status:</span>
                    <select
                      id="admin-order-filter-dropdown"
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold uppercase text-slate-600 focus:outline-none focus:bg-white cursor-pointer"
                      value={orderFilter}
                      onChange={(e) => setOrderFilter(e.target.value)}
                    >
                      <option value="All">Semua Transaksi</option>
                      {Object.values(TrackingStatus).map(st => (
                        <option key={st} value={st}>{statusLabels[st] || st}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    id="toggle-deleted-orders"
                    type="button"
                    onClick={() => setShowDeletedOnly(!showDeletedOnly)}
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-2xs border ${showDeletedOnly ? 'bg-slate-800 text-white border-slate-950 hover:bg-slate-700' : 'bg-rose-50 text-rose-600 border-rose-100/50 hover:bg-rose-100'}`}
                  >
                    {showDeletedOnly ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Tampilkan Pesanan Aktif
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" /> Lihat Tong Sampah
                      </>
                    )}
                  </button>

                  <button
                    id="export-csv-btn"
                    type="button"
                    onClick={exportOrdersToCSV}
                    className="flex items-center gap-1.5 px-4 py-2 bg-pink-50 hover:bg-pink-100 text-pink-600 border border-pink-100/50 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-2xs"
                    title="Ekspor CSV Laporan Transaksi"
                  >
                    <Download className="w-3.5 h-3.5" /> Ekspor CSV
                  </button>
                </div>
              </div>

              {/* Orders row list */}
              {filteredOrders.length === 0 ? (
                <div className="py-20 text-center border border-dashed border-pink-100 bg-white rounded-2xl">
                  <ShieldAlert className="w-8 h-8 text-pink-300 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-slate-700">Tidak Ada Transaksi Ditemukan</p>
                  <p className="text-xs font-light text-slate-400 mt-1">
                    Coba sesuaikan kata kunci pencarian atau kriteria filter Anda.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredOrders.map((o) => (
                    <div
                       key={o.id}
                       className="bg-white border border-pink-50 rounded-2xl p-5 md:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6 hover:border-pink-100/50 transition-all duration-300"
                    >
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex items-center gap-1 bg-slate-50 border border-slate-100 rounded-lg px-2 py-0.5">
                            <span className="font-mono text-xs font-bold tracking-widest text-slate-800">
                              {o.order_code}
                            </span>
                            <button
                              id={`copy-admin-code-${o.id}`}
                              type="button"
                              onClick={() => handleCopyOrderCode(o.id, o.order_code)}
                              className="p-1 text-slate-400 hover:text-pink-500 rounded-md transition-all cursor-pointer"
                              title="Salin referensi pesanan"
                            >
                              {copiedOrderId === o.id ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                          <span className="text-xs font-light text-slate-400">
                            {new Date(o.created_at).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric'
                            })}
                          </span>
                          <span className={`text-[10px] uppercase font-bold tracking-widest border rounded-full px-2.5 py-0.5 ${o.status === TrackingStatus.COMPLETED ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : o.status === TrackingStatus.PAYMENT_VERIFICATION ? 'bg-amber-50 text-amber-500 border-amber-100' : 'bg-pink-50 text-pink-500 border-pink-100'}`}>
                            {statusLabels[o.status as TrackingStatus] || o.status}
                          </span>

                          {/* Lightbox Trigger if payment receipt is attached */}
                          {o.payment_receipt ? (
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              <button
                                id={`view-receipt-${o.id}`}
                                type="button"
                                onClick={() => {
                                  void handleOpenReceipt(o);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 border border-emerald-100 rounded-full transition-all font-semibold text-[10px] cursor-pointer"
                              >
                                <Eye className="w-3 h-3" /> Bukti Bayar Terlampir 📎
                              </button>

                              {o.status === TrackingStatus.PAYMENT_VERIFICATION ? (
                                <>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-600 border border-amber-200 rounded-full font-bold text-[10px]">
                                    ⚠️ Bukti Belum Diverifikasi
                                  </span>
                                  <button
                                    id={`verify-receipt-${o.id}`}
                                    type="button"
                                    onClick={() => {
                                      requestConfirmation(
                                        'Verifikasi Pembayaran',
                                        `Setujui bukti pembayaran untuk pesanan ${o.order_code}? Pesanan akan masuk ke tahap pemrosesan.`,
                                        () => handleVerifyPayment(o, 'approve'),
                                        { confirmText: 'Verifikasi pembayaran', theme: 'emerald' }
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-full transition-all font-bold text-[10px] cursor-pointer shadow-2xs"
                                  >
                                    <Check className="w-3 h-3" /> Verifikasi Pembayaran
                                  </button>
                                  <button type="button" onClick={() => void handleVerifyPayment(o, 'reject')} className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-50 text-rose-600 border border-rose-200 rounded-full font-bold text-[10px]">Tolak bukti</button>
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-full font-bold text-[10px]">
                                  ✅ Bukti Terverifikasi
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-slate-50 text-slate-400 border border-slate-100 rounded-full text-[10px] italic">
                              Belum unggah bukti
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-y-1 gap-x-4 text-xs">
                          <div>
                            <span className="text-[9px] uppercase font-bold tracking-widest text-slate-400 block">Pelanggan</span>
                            <span className="font-semibold text-slate-800 block md:mt-0.5">{o.customer_name}</span>
                          </div>
                          <div>
                            <span className="text-[9px] uppercase font-bold tracking-widest text-slate-400 block">WhatsApp</span>
                            <a 
                              href={`https://wa.me/${o.whatsapp}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-emerald-600 hover:underline flex items-center gap-1 md:mt-0.5"
                            >
                              +{o.whatsapp} <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          </div>
                          <div>
                            <span className="text-[9px] uppercase font-bold tracking-widest text-slate-400 block">Total Pembayaran</span>
                            <span className="font-bold text-rose-500 block md:mt-0.5 font-mono">
                              Rp {o.total_price.toLocaleString('id-ID')}
                            </span>
                          </div>
                        </div>

                        <div>
                          <span className="text-[9px] uppercase font-bold tracking-widest text-slate-400 block">Produk Pemesanan Jastip</span>
                          <span className="text-xs font-medium text-slate-700">{o.product} <span className="font-bold text-slate-400">x{o.quantity}</span></span>
                        </div>

                        {o.notes && (
                          <div className="bg-slate-50 border border-slate-100 p-2.5 rounded-lg text-[11px] font-light text-slate-500">
                            <strong>Catatan Klien:</strong> "{o.notes}"
                          </div>
                        )}
                        {o.legacy_status && <div className="bg-amber-50 border border-amber-100 p-2 rounded-lg text-[10px] text-amber-800">Status lama “{o.legacy_status}” disimpan untuk audit. Pesanan masuk antrean konfirmasi admin.</div>}
                        {o.current_offer && (
                          <div className="bg-indigo-50/60 border border-indigo-100 p-2.5 rounded-lg text-[11px] text-slate-600 space-y-1">
                            <strong>Penawaran v{o.current_offer.version} · {o.current_offer.status === 'pending' ? 'menunggu jawaban customer' : o.current_offer.status === 'accepted' ? 'disetujui customer' : o.current_offer.status}</strong>
                            <p>{o.current_offer.quantity} unit × Rp {o.current_offer.actual_unit_price.toLocaleString('id-ID')} + biaya jastip Rp {o.current_offer.jastip_fee.toLocaleString('id-ID')} + tambahan Rp {o.current_offer.additional_fee.toLocaleString('id-ID')}</p>
                            <p className="font-bold">Final: Rp {o.current_offer.final_total.toLocaleString('id-ID')}</p>
                            {o.current_offer.notes && <p>Catatan: {o.current_offer.notes}</p>}
                          </div>
                        )}

                        {/* Resi & Catatan Sourcing details */}
                        {(o.resi_number || o.admin_notes) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1.5 pt-2 border-t border-dashed border-slate-100">
                            {o.resi_number && (
                              <div className="text-xs">
                                <span className="text-[9px] uppercase font-bold text-slate-400 block font-mono">Resi Pengiriman Domestik</span>
                                <span className="font-mono font-medium text-slate-800 bg-slate-50 border border-slate-100 px-1.5 py-0.5 rounded text-[11px]">{o.resi_number}</span>
                              </div>
                            )}
                            {o.admin_notes && (
                              <div className="text-xs">
                                <span className="text-[9px] uppercase font-bold text-slate-400 block">Catatan Sourcing Admin</span>
                                <p className="text-slate-500 italic text-[11px] truncate" title={o.admin_notes}>"{o.admin_notes}"</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Dropdown status modifier controller & quick actions */}
                      <div className="border-t border-slate-50 pt-4 md:border-transparent md:pt-0 shrink-0 flex flex-col gap-2 md:-mt-1 md:w-52">
                        {showDeletedOnly ? (
                          <>
                            <button
                              id={`restore-order-btn-${o.id}`}
                              type="button"
                              onClick={() => handleRestoreOrder(o.id)}
                              className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl py-2.5 text-[11px] font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer active:scale-98"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Kembalikan Reservasi
                            </button>

                            <button
                              id={`permanent-delete-order-btn-${o.id}`}
                              type="button"
                              onClick={() => handleDeleteOrderPermanently(o.id)}
                              className="w-full flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/40 rounded-xl py-2.5 text-[11px] font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer active:scale-98"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-500" /> Hapus Permanen
                            </button>
                          </>
                        ) : (
                          <>
                            {(o.status === TrackingStatus.PENDING_CONFIRMATION || o.status === TrackingStatus.AWAITING_APPROVAL) && <button type="button" onClick={() => { setOfferOrder(o); setOfferUnitPrice(o.estimated_unit_price ?? (o.quantity ? Math.round(o.total_price / o.quantity) : 0)); setOfferQuantity(o.current_offer?.quantity ?? o.quantity); setOfferJastipFee(o.current_offer?.jastip_fee ?? 0); setOfferAdditionalFee(o.current_offer?.additional_fee ?? 0); setOfferNotes(o.current_offer?.notes ?? ''); }} className="w-full flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl py-2.5 text-[11px] font-bold uppercase tracking-wider"><Plus className="w-3.5 h-3.5" /> Buat / Perbarui Penawaran</button>}
                            <button
                              id={`update-detail-btn-${o.id}`}
                              type="button"
                              onClick={() => openDetailedStatusModal(o)}
                              className="w-full flex items-center justify-center gap-1.5 bg-pink-500 hover:bg-pink-600 text-white rounded-xl py-2.5 text-[11px] font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer active:scale-98"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Ubah Status & Resi
                            </button>

                            <button
                              id={`quick-whatsapp-btn-${o.id}`}
                              type="button"
                              onClick={() => setWaModalOrder(o)}
                              className="w-full flex items-center justify-center gap-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl py-2.5 text-[11px] font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer active:scale-98"
                            >
                              <MessageSquare className="w-3.5 h-3.5" /> Notifikasi WhatsApp
                            </button>

                            <button
                              id={`issue-tracking-token-btn-${o.id}`}
                              type="button"
                              onClick={() => handleIssueTrackingToken(o)}
                              className="w-full flex items-center justify-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-100 rounded-xl py-2.5 text-[11px] font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-98"
                            >
                              <Copy className="w-3.5 h-3.5" /> Terbitkan Token Lacak
                            </button>

                            <button
                              id={`print-invoice-btn-${o.id}`}
                              type="button"
                              onClick={() => setShowInvoiceModalOrder(o)}
                              className="w-full flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl py-2.5 text-[11px] font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer active:scale-98"
                            >
                              <Receipt className="w-3.5 h-3.5 text-pink-500" /> Cetak Struk Belanja
                            </button>

                            <button
                              id={`delete-order-btn-${o.id}`}
                              type="button"
                              onClick={() => handleDeleteOrder(o.id)}
                              className="w-full flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/40 rounded-xl py-2 text-[11px] font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer active:scale-98"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-500" /> Hapus Reservasi
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: CLIENT REVIEWS TESTIMONIAL ENTRIES */}
          {activeTab === 'testimonials' && (
            <div className="space-y-6 animate-fade-in">
              <h3 className="text-base font-semibold text-slate-800">Repositori Ulasan Klien ({testimonials.length})</h3>

              {testimonials.length === 0 ? (
                <div className="bg-white border border-pink-50 rounded-2xl p-10 text-center text-xs text-slate-400">
                  Belum ada ulasan pelanggan yang tersimpan.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {testimonials.map((t) => (
                    <div
                      key={t.id}
                      className="bg-white border border-pink-50 p-6 rounded-2xl flex flex-col justify-between shadow-xs relative"
                    >
                      <div>
                        <div className="flex justify-between items-start mb-4">
                          <div className="flex gap-0.5 text-amber-400">
                            {[...Array(5)].map((_, idx) => (
                              <span key={idx} className="text-lg">
                                {idx < t.rating ? '★' : '☆'}
                              </span>
                            ))}
                          </div>
                          
                          <button
                            id={`del-review-${t.id}`}
                            onClick={() => handleDeleteTestimonial(t.id)}
                            className="p-1.5 border border-slate-100 hover:border-red-200 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded-lg transition-all cursor-pointer"
                            title="Hapus Ulasan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <p className="text-xs font-light text-slate-500 leading-normal italic mb-6">
                          "{t.review}"
                        </p>
                      </div>

                      <div className="flex items-center gap-3 border-t border-slate-50 pt-4">
                        {t.image ? (
                          <img src={t.image} alt={t.customer_name} className="w-8 h-8 rounded-full object-cover shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-pink-50 border border-pink-100 flex items-center justify-center text-pink-500 font-semibold text-xs shrink-0">
                            {(t.customer_name || 'P').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <h4 className="text-xs font-semibold text-slate-800 leading-tight">{t.customer_name}</h4>
                          <span className="text-[9px] uppercase tracking-widest text-pink-400 font-extrabold block">Penulis Ulasan</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* LIGHTBOX: Payment Proof Snapshot Viewer */}
      {receiptLightbox && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl p-6 w-full max-w-lg border border-pink-50 shadow-2xl relative flex flex-col max-h-[85vh]">
            <div className="flex justify-between items-center border-b border-rose-50 pb-3 mb-4 shrink-0">
              <div>
                <span className="text-[10px] tracking-widest font-extrabold text-pink-400 uppercase font-mono">Bukti Transfer Konfirmasi</span>
                <h4 className="text-sm font-bold text-slate-800">Snapshot Kertas Transfer Klien</h4>
              </div>
              <button 
                id="close-lightbox-btn"
                onClick={() => {
                  setReceiptLightbox(null);
                  setReceiptLightboxOrder(null);
                }}
                className="text-slate-400 hover:text-rose-500 font-bold uppercase text-[10px] tracking-wider bg-slate-50 border border-slate-100 hover:bg-rose-50 px-3 py-1.5 rounded-full transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
            
            <div className="flex-1 overflow-auto rounded-2xl border border-slate-100 bg-slate-50 flex items-center justify-center p-2">
              <img 
                src={receiptLightbox} 
                alt="Bukti Pembayaran Realized" 
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[50vh] object-contain rounded-xl shadow-xs"
              />
            </div>
            
            <div className="mt-4 pt-3 border-t border-rose-50 shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
              <p className="text-[11px] text-slate-500 font-light max-w-xs leading-relaxed">
                Periksa kesesuaian nilai nominal transfer Bank sesuai tagihan pesanan sebelum memperbarui status ke "Pembayaran Berhasil / Diproses".
              </p>
              {receiptLightboxOrder && receiptLightboxOrder.status === TrackingStatus.PAYMENT_VERIFICATION ? (
                <button
                  id="lightbox-verify-btn"
                  type="button"
                  onClick={async () => {
                    await handleVerifyPayment(receiptLightboxOrder, 'approve');
                    setReceiptLightboxOrder(null);
                    setReceiptLightbox(null);
                  }}
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-sm active:scale-95 shrink-0"
                >
                  <Check className="w-4 h-4 stroke-[3]" /> Verifikasi & Proses Pesanan
                </button>
              ) : (
                <span className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl font-bold text-xs shrink-0">
                  ✓ Pembayaran Terverifikasi (Paid)
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {offerOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateOffer} className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-4">
            <h3 className="font-bold text-slate-800">Penawaran untuk {offerOrder.order_code}</h3>
            <p className="text-sm text-slate-500">{offerOrder.product} · diminta {offerOrder.quantity} unit. Stok katalog tidak diubah.</p>
            <label className="block text-xs">Harga aktual per unit<input required min="0" step="1" type="number" value={offerUnitPrice} onChange={e => setOfferUnitPrice(Number(e.target.value))} className="mt-1 w-full border rounded-lg p-2" /></label>
            <label className="block text-xs">Jumlah tersedia<input required min="1" max={offerOrder.quantity} step="1" type="number" value={offerQuantity} onChange={e => setOfferQuantity(Number(e.target.value))} className="mt-1 w-full border rounded-lg p-2" /></label>
            <label className="block text-xs">Biaya jastip<input required min="0" step="1" type="number" value={offerJastipFee} onChange={e => setOfferJastipFee(Number(e.target.value))} className="mt-1 w-full border rounded-lg p-2" /></label>
            <label className="block text-xs">Biaya tambahan<input required min="0" step="1" type="number" value={offerAdditionalFee} onChange={e => setOfferAdditionalFee(Number(e.target.value))} className="mt-1 w-full border rounded-lg p-2" /></label>
            <label className="block text-xs">Catatan penawaran<textarea value={offerNotes} onChange={e => setOfferNotes(e.target.value)} className="mt-1 w-full border rounded-lg p-2" maxLength={1000} /></label>
            <p className="font-bold text-rose-600">Total final: Rp {(offerUnitPrice * offerQuantity + offerJastipFee + offerAdditionalFee).toLocaleString('id-ID')}</p>
            <div className="flex gap-3"><button type="button" onClick={() => setOfferOrder(null)} className="flex-1 border rounded-lg p-2">Batal</button><button disabled={actionLoading} className="flex-1 bg-indigo-600 text-white rounded-lg p-2">{actionLoading ? 'Menyimpan…' : 'Kirim penawaran'}</button></div>
          </form>
        </div>
      )}

      {/* MODAL: Detailed Tracking Status Modifier (Status + Resi + Notes) */}
      {detailedStatusOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-lg border border-pink-50 shadow-2xl space-y-6 animate-scale-up">
            <div className="flex justify-between items-center border-b border-rose-50 pb-4">
              <div>
                <span className="text-[10px] tracking-widest font-extrabold text-pink-500 uppercase font-mono">Modul Manajer Sourcing</span>
                <h3 className="text-base font-bold text-slate-800">Ubah Status & Alur Pelacakan</h3>
              </div>
              <button 
                id="close-dst-btn"
                type="button"
                onClick={() => setDetailedStatusOrder(null)}
                className="text-slate-400 hover:text-slate-600 text-xs font-bold uppercase bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-100 transition-all cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleUpdateOrderStatusDetailed} className="space-y-4 text-left">
              <div className="bg-pink-50/25 border border-pink-100/50 rounded-xl p-4 text-xs text-slate-600 space-y-1.5">
                <p><strong>Kode Order:</strong> <span className="font-mono bg-white px-1.5 py-0.5 rounded border border-pink-50">{detailedStatusOrder.order_code}</span></p>
                <p><strong>Nama Klien:</strong> {detailedStatusOrder.customer_name}</p>
                <p><strong>Pemesanan:</strong> {detailedStatusOrder.product} ({detailedStatusOrder.quantity}x)</p>
                <p><strong>Total Transfer:</strong> <span className="font-semibold text-rose-500">Rp {detailedStatusOrder.total_price.toLocaleString('id-ID')}</span></p>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Status Pelacakan Aktif</label>
                <select
                  id="modal-dst-status"
                  className="w-full bg-slate-50 border border-slate-100 text-xs font-semibold uppercase rounded-xl p-3 text-slate-700 focus:outline-none focus:bg-white cursor-pointer"
                  value={dstStatus}
                  onChange={(e) => {
                    const newStatus = e.target.value as TrackingStatus;
                    setDstStatus(newStatus);
                  }}
                >
                  {[detailedStatusOrder.status, ...(detailedStatusOrder.status === TrackingStatus.PROCESSING ? [TrackingStatus.SHIPPED] : detailedStatusOrder.status === TrackingStatus.SHIPPED ? [TrackingStatus.COMPLETED] : [])].map((st) => (
                    <option key={st} value={st}>{statusLabels[st] || st}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Nomor Resi Domestik (Kurir Lokal)</label>
                <input
                  id="modal-dst-resi"
                  type="text"
                  placeholder="Contoh: JNE0194883103 atau JT882039148"
                  className="w-full bg-slate-50 border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                  value={dstResi}
                  onChange={(e) => setDstResi(e.target.value)}
                />
                <p className="text-[9px] text-slate-400 mt-1">Kosongkan jika paket belum diserahkan ke kurir lokal Indonesia.</p>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1">Catatan Khusus Tim Sourcing Specialist</label>
                <textarea
                  id="modal-dst-notes"
                  rows={2}
                  placeholder="Contoh: Paket sedang dalam transit menuju Hub Munich atau Barang sudah lulus inspeksi butik."
                  className="w-full bg-slate-50 border border-slate-100 text-xs rounded-xl p-3 text-slate-700"
                  value={dstNotes}
                  onChange={(e) => setDstNotes(e.target.value)}
                />
                <p className="text-[9px] text-slate-400 mt-1">Catatan ini akan tersaji langsung dalam timeline halaman pelacakan klien secara real-time.</p>
              </div>

              <div className="border-t border-slate-100 pt-4 mt-2">
                <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Riwayat Perubahan Status</label>
                <div className="bg-slate-50 border border-slate-100 text-[10px] p-3 rounded-xl max-h-32 overflow-y-auto space-y-1">
                  {orderHistory.length ? orderHistory.map((entry, idx) => <div key={`${entry.updated_at}-${idx}`} className="flex justify-between gap-3"><span>{statusLabels[entry.status] || entry.status}</span><time>{new Date(entry.updated_at).toLocaleString('id-ID')}</time></div>) : <p className="text-slate-400">Belum ada riwayat perubahan status.</p>}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4 mt-2">
                <label className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2">Riwayat Notifikasi Otomatis</label>
                {detailedStatusOrder.customer_email ? (
                  <p className="text-xs text-slate-600 mb-2">
                    <strong>Email Klien:</strong> <span className="text-pink-600 font-medium">{detailedStatusOrder.customer_email}</span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-400 mb-2 italic">Klien tidak mendaftarkan email untuk notifikasi otomatis.</p>
                )}
                
                <div className="bg-slate-900 text-slate-300 font-mono text-[10px] p-3 rounded-xl max-h-36 overflow-y-auto space-y-1.5 scrollbar-thin">
                  {detailedStatusOrder.notifications_log && detailedStatusOrder.notifications_log.length > 0 ? (
                    detailedStatusOrder.notifications_log.map((log: string, idx: number) => (
                      <div key={idx} className="border-b border-slate-800 pb-1.5 last:border-0 last:pb-0">
                        {log}
                      </div>
                    ))
                  ) : (
                    <div className="text-slate-500 italic text-center py-2">Belum ada riwayat pengiriman notifikasi untuk order ini.</div>
                  )}
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  id="modal-dst-cancel"
                  type="button"
                  onClick={() => setDetailedStatusOrder(null)}
                  className="w-1/3 border border-slate-200 text-slate-500 hover:text-slate-700 py-3 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer bg-white"
                >
                  Batal
                </button>
                <button
                  id="modal-dst-submit"
                  type="submit"
                  disabled={actionLoading}
                  className="w-2/3 bg-pink-500 hover:bg-pink-600 text-white font-bold py-3 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1 hover:shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  {actionLoading ? 'Menyimpan...' : 'Perbarui Alur Pelacakan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Backward Status Warning Confirmation */}
      {pendingBackwardStatus && detailedStatusOrder && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm border border-rose-100 shadow-2xl space-y-4 animate-scale-up text-center">
            <div className="mx-auto w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center text-rose-500 text-xl font-bold">
              ⚠️
            </div>
            <h4 className="text-sm font-bold text-slate-800">Konfirmasi Mundur Status</h4>
            <p className="text-xs text-slate-500 font-light leading-relaxed">
              Anda akan memundurkan status pesanan dari <strong>{statusLabels[detailedStatusOrder.status as TrackingStatus] || detailedStatusOrder.status}</strong> kembali ke <strong>{statusLabels[pendingBackwardStatus] || pendingBackwardStatus}</strong>.
            </p>
            <p className="text-[11px] text-slate-400 font-light bg-slate-50 p-2.5 rounded-lg border border-slate-100">
              Tindakan memundurkan status biasanya dilakukan jika ada pembatalan atau verifikasi ulang pembayaran.
            </p>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPendingBackwardStatus(null)}
                className="flex-1 border border-slate-200 text-slate-500 hover:text-slate-700 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer bg-white"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setDstStatus(pendingBackwardStatus);
                  setPendingBackwardStatus(null);
                }}
                className="flex-1 bg-rose-500 hover:bg-rose-600 text-white font-bold py-2.5 rounded-xl text-xs uppercase tracking-wider transition-all cursor-pointer"
              >
                Ya, Mundurkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WhatsApp Customer Follow-Up Template Generator */}
      {waModalOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-lg border border-emerald-50 shadow-2xl space-y-6">
            <div className="flex justify-between items-center border-b border-emerald-100 pb-4">
              <div className="text-left">
                <span className="text-[10px] tracking-widest font-extrabold text-emerald-600 uppercase font-mono">Customer Relationship Engine</span>
                <h3 className="text-base font-bold text-slate-800">Templat Hubungi Klien (WhatsApp)</h3>
              </div>
              <button 
                id="close-wa-btn"
                type="button"
                onClick={() => setWaModalOrder(null)}
                className="text-slate-400 hover:text-slate-600 text-[10px] font-bold uppercase bg-slate-50 border border-slate-100 px-3 py-1.5 rounded-full cursor-pointer transition-all"
              >
                Tutup
              </button>
            </div>

            <div className="space-y-4 text-left">
              <p className="text-xs text-slate-500 font-light leading-relaxed">
                Pilih salah satu templat notifikasi siap pakai di bawah ini. Sistem kami akan menyusun pesan kustom secara dinamis sesuai detail pembelian klien dan meluncurkannya ke WhatsApp:
              </p>

              <div className="space-y-3.5">
                {/* Template 1 CARD */}
                <button
                  id="wa-tpl-1"
                  type="button"
                  onClick={() => {
                    let text = `Halo Kak ${waModalOrder.customer_name}! Permintaan jastip ${waModalOrder.order_code} sudah kami terima. Admin sedang memeriksa ketersediaan ${waModalOrder.product} sebanyak ${waModalOrder.quantity} unit dan akan mengirim penawaran harga final. Harga katalog masih estimasi; pembayaran belum perlu dilakukan.`;
                    window.open(`https://api.whatsapp.com/send?phone=${waModalOrder.whatsapp.replace(/\D/g, '')}&text=${encodeURIComponent(text)}`, '_blank');
                  }}
                  className="w-full border border-slate-100 bg-slate-50/50 hover:border-emerald-200 hover:bg-emerald-50/20 p-4 rounded-2xl transition-all cursor-pointer text-left space-y-1 block hover:-translate-y-0.5 duration-200"
                >
                  <p className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                    <CheckSquare className="w-3.5 h-3.5" /> 1. Permintaan Diterima
                  </p>
                  <p className="text-[10px] text-slate-400 font-mono">Skenario: Konfirmasi penerimaan permintaan sebelum admin mengirim penawaran.</p>
                </button>

                {/* Template 2 CARD */}
                <button
                  id="wa-tpl-2"
                  type="button"
                  onClick={() => {
                    let text = `Halo Kak ${waModalOrder.customer_name}! Kabar gembira dari Germany 🇩🇪, pesanan tumbler "${waModalOrder.product}" Anda telah berhasil dibeli dari butik resmi oleh Sourcing Specialist byDSI! Saat ini produk sedang disiapkan di Sourcing Hub Munich untuk dikirim via kargo udara ke Indonesia.\n\nPantau status dengan token pelacakan privat yang Anda terima saat pemesanan. Referensi pesanan: ${waModalOrder.order_code}. Terima kasih atas kepercayaan kakak! 💖`;
                    window.open(`https://api.whatsapp.com/send?phone=${waModalOrder.whatsapp.replace(/\D/g, '')}&text=${encodeURIComponent(text)}`, '_blank');
                  }}
                  className="w-full border border-slate-100 bg-slate-50/50 hover:border-emerald-200 hover:bg-emerald-50/20 p-4 rounded-2xl transition-all cursor-pointer text-left space-y-1 block hover:-translate-y-0.5 duration-200"
                >
                  <p className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                    <CheckSquare className="w-3.5 h-3.5" /> 2. Konfirmasi Sourcing Hub Munich (Ready)
                  </p>
                  <p className="text-[10px] text-slate-400 font-mono">Skenario: Sourcing specialist sukses mengamankan produk asli dari butik Jerman / luar negeri.</p>
                </button>

                {/* Template 3 CARD */}
                <button
                  id="wa-tpl-3"
                  type="button"
                  onClick={() => {
                    let text = `Halo Kak ${waModalOrder.customer_name}! Kabar gembira 🥳, pesanan tumbler "${waModalOrder.product}" Anda kini telah tiba di Indonesia dan diserahterimakan ke kurir logistik domestik.\n\n📦 Nomor Resi Pengiriman: ${waModalOrder.resi_number || 'Sedang Diproses'}\n\nKakak bisa melacak posisi kurir lokal dengan nomor resi tersebut. Terima kasih telah berbelanja di Jastip byDSI, ditunggu ulasan cantiknya ya kak! 💕`;
                    window.open(`https://api.whatsapp.com/send?phone=${waModalOrder.whatsapp.replace(/\D/g, '')}&text=${encodeURIComponent(text)}`, '_blank');
                  }}
                  className="w-full border border-slate-100 bg-slate-50/50 hover:border-emerald-200 hover:bg-emerald-50/20 p-4 rounded-2xl transition-all cursor-pointer text-left space-y-1 block hover:-translate-y-0.5 duration-200"
                >
                  <p className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                    <CheckSquare className="w-3.5 h-3.5" /> 3. Kabar Pengiriman Domestik & Paket Resi
                  </p>
                  <p className="text-[10px] text-slate-400 font-mono">Skenario: Paket tumbler sudah lolos bea cukai RI dan diserahkan ke logistik nasional beserta No. Resi.</p>
                </button>
              </div>

              <div className="bg-amber-50 border border-amber-100 rounded-xl p-3.5 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-[10px] text-amber-800 font-light leading-relaxed text-left">
                  <strong>Pemberitahuan:</strong> Memilih tombol di atas akan membuka WhatsApp Web / Aplikasi WhatsApp secara otomatis dengan nomor penerima dan draf teks yang terisi rapi.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADMIN ELEGAN E-STRUK BELANJA & INVOICE */}
      {showInvoiceModalOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in print:bg-white print:p-0 print:absolute print:inset-0 font-sans">
          <div className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-md border border-slate-100 shadow-2xl relative space-y-4 animate-scale-up print:border-none print:shadow-none print:p-0">
            {/* Header Actions */}
            <div className="flex justify-between items-center pb-3 border-b border-rose-50 print:hidden">
              <div className="text-left font-sans">
                <span className="text-[9px] tracking-widest font-extrabold text-pink-500 uppercase font-mono font-bold">Boutique Receipt Engine</span>
                <h3 className="text-sm font-bold text-slate-800">Pratinjau Struk untuk Admin</h3>
              </div>
              <div className="flex items-center gap-2 font-sans">
                <button
                  id="print-admin-struk-btn"
                  type="button"
                  onClick={() => {
                    window.print();
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-2xs"
                >
                  <Printer className="w-3.5 h-3.5" /> Cetak / PDF
                </button>
                <button
                  id="close-admin-struk-btn"
                  type="button"
                  onClick={() => setShowInvoiceModalOrder(null)}
                  className="text-slate-400 hover:text-slate-600 text-xs font-bold uppercase bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-100 transition-all cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>


            {/* Receipt Thermal/Paper Visual Representation */}
            <div className="print-receipt-container bg-slate-50 border border-slate-200/60 rounded-2xl p-5 font-mono text-xs text-slate-700 shadow-2xs relative overflow-hidden print:bg-white print:border-none">
              {/* Decorative Jagged Receipt Top */}
              <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-radial from-slate-200 to-transparent bg-[length:10px_6px] bg-repeat-x print:hidden"></div>
              
              <div className="space-y-4 pt-1">
                {/* Brand Logo & Location */}
                <div className="text-center space-y-1">
                  <img
                    src="/assets/aistudio/image_f0a0d6f4.png"
                    alt="Jastip byDSI Logo"
                    className="w-12 h-12 rounded-xl object-cover mx-auto mb-1.5 border border-pink-200/70"
                  />
                  <h4 className="text-sm font-extrabold text-slate-800 tracking-wider">★ JASTIP byDSI ★</h4>
                  <p className="text-[10px] text-slate-400 font-light leading-none">PREMIUM SOURCING CONCIERGE</p>
                  <p className="text-[9px] text-slate-400 uppercase">Munich Hub (DE) • Jakarta Sorting (ID)</p>
                  <p className="text-[9px] text-slate-400 italic">WhatsApp: +62 856-4905-9650 (byDSI Support)</p>
                </div>

                <div className="w-full border-t border-dashed border-slate-300 my-2"></div>

                {/* Meta details */}
                <div className="space-y-1 text-[10px] text-slate-600">
                  <div className="flex justify-between">
                    <span>NO. TRACK / INVOICE :</span>
                    <span className="font-semibold">{showInvoiceModalOrder.order_code}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>TANGGAL TRANSAKSI :</span>
                    <span>
                      {new Date(showInvoiceModalOrder.created_at).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric'
                      })} {new Date(showInvoiceModalOrder.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>NAMA KLIEN :</span>
                    <span className="uppercase">{showInvoiceModalOrder.customer_name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>WHATSAPP :</span>
                    <span>+{showInvoiceModalOrder.whatsapp}</span>
                  </div>
                </div>

                <div className="w-full border-t border-dashed border-slate-300 my-2"></div>

                {/* Item List */}
                <div className="space-y-2">
                  <div className="flex justify-between font-bold text-slate-800 text-[10px]">
                    <span className="w-2/3">DESKRIPSI BARANG IMPORED</span>
                    <span className="w-1/3 text-right">TOTAL</span>
                  </div>
                  <div className="w-full border-t border-slate-200"></div>

                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-800">{showInvoiceModalOrder.product}</span>
                      <span className="font-semibold text-slate-800 shrink-0">
                        Rp {showInvoiceModalOrder.total_price.toLocaleString('id-ID')}
                      </span>
                    </div>
                    <div className="text-[9px] text-slate-400">
                      Spesifikasi: 100% Produk Autentik • Qty: {showInvoiceModalOrder.quantity} x Rp {(showInvoiceModalOrder.total_price / showInvoiceModalOrder.quantity).toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>

                <div className="w-full border-t border-dashed border-slate-300 my-2"></div>

                {/* Subtotals & Taxes */}
                <div className="space-y-1 text-[10px] text-slate-600">
                  <div className="flex justify-between">
                    <span>SUBTOTAL BELANJA :</span>
                    <span>Rp {showInvoiceModalOrder.total_price.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>BEA MASUK & IMPORT TAX :</span>
                    <span>Rp 0</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SOP & LOGISTICS COURIER :</span>
                    <span>DITANGGUNG BARANG</span>
                  </div>
                  <div className="flex justify-between">
                    <span>PENGIRIMAN LOGISTIK :</span>
                    <span className="text-emerald-600 font-semibold uppercase">GRATIS PROTEKSI</span>
                  </div>

                  <div className="w-full border-t border-slate-200 my-2"></div>

                  <div className="flex justify-between text-xs font-bold text-slate-800">
                    <span>TOTAL BAYAR :</span>
                    <span className="text-rose-600">Rp {showInvoiceModalOrder.total_price.toLocaleString('id-ID')}</span>
                  </div>
                </div>

                <div className="w-full border-t border-dashed border-slate-300 my-2"></div>

                {/* PAYMENT STATUS MARK */}
                <div className="text-center py-2 border border-slate-300/50 rounded-xl bg-white/60 space-y-1">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 leading-none">STATUS TRANSAKSI</p>
                  {showInvoiceModalOrder.payment_status !== 'verified' ? (
                    <span className="text-xs font-extrabold text-amber-500 uppercase font-mono tracking-widest animate-pulse">
                      ● MENUNGGU TRANSFER
                    </span>
                  ) : (
                    <span className="text-xs font-extrabold text-emerald-600 uppercase font-mono tracking-widest">
                      ✔ LUNAS & BERHASIL DIVERIFIKASI
                    </span>
                  )}
                  <p className="text-[8px] text-slate-400 font-light">Metode: Bank BCA Virtual / Manual (byDSI Trust)</p>
                </div>

                {/* Mock Barcode Pattern */}
                <div className="text-center space-y-1.5 pt-2">
                  <p className="font-mono text-slate-400 tracking-[-0.05em] text-xs leading-none select-none opacity-80">
                    ||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||
                  </p>
                  <p className="text-[8px] text-slate-400 tracking-widest font-mono">
                    **{showInvoiceModalOrder.order_code}**
                  </p>
                </div>

                {/* Footer Signature Note */}
                <div className="text-center pt-2 space-y-1">
                  <p className="text-[8px] text-slate-400 leading-normal italic">
                    "Semua barang yang disediakan adalah asli (100% genuine) hasil kurasi butik resmi di Munich, Jerman / USA. Dilengkapi jaminan pabean PMK."
                  </p>
                  <p className="text-[9px] font-bold text-slate-500 font-mono mt-1">
                    Petugas Shopper: Devina Sofia
                  </p>
                </div>
              </div>
            </div>

            {/* Print Note Info */}
            <p className="text-[10px] text-slate-400 font-light text-center print:hidden">
              Gunakan opsi <strong>Cetak / Simpan</strong> untuk mengunduh struk ini sebagai file PDF resmi atau mencetaknya ke printer kasir/kertas domestik.
            </p>
          </div>
        </div>
      )}

      {issuedTrackingLink && (
        <div className="fixed inset-0 z-[110] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in print:hidden">
          <div className="bg-white rounded-3xl p-6 w-full max-w-lg border border-indigo-100 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-slate-800">Token pelacakan baru</h3>
            <p className="text-xs text-slate-500">Token ini hanya ditampilkan sekarang. Kirimkan tautan kepada pemilik pesanan melalui kanal pribadi.</p>
            <input
              aria-label="Tautan token pelacakan"
              readOnly
              value={issuedTrackingLink}
              onFocus={(event) => event.currentTarget.select()}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(issuedTrackingLink);
                    setSyncSuccessMsg('Tautan token pelacakan disalin. Kirimkan secara pribadi kepada pelanggan.');
                  } catch {
                    setErrorMsg('Gagal menyalin tautan. Pilih dan salin tautan secara manual.');
                  }
                }}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white"
              >
                Salin Tautan
              </button>
              <button
                type="button"
                onClick={() => setIssuedTrackingLink(null)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM CONFIRMATION DIALOG MODAL */}
      {confirmDialog && confirmDialog.isOpen && (
        <div className="fixed inset-0 z-[100] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in print:hidden">
          <div className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-md border border-pink-100/50 shadow-2xl space-y-6 text-center animate-scale-up">
            <div className="flex flex-col items-center space-y-3.5">
              <div className={`p-4 rounded-full ${
                confirmDialog.theme === 'rose' ? 'bg-rose-50 text-rose-600' :
                confirmDialog.theme === 'emerald' ? 'bg-emerald-50 text-emerald-600' :
                confirmDialog.theme === 'slate' ? 'bg-slate-100 text-slate-700' :
                'bg-pink-50 text-pink-600'
              }`}>
                <Info className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-slate-800 tracking-tight">{confirmDialog.title}</h3>
              <p className="text-sm text-slate-500 font-light leading-relaxed">
                {confirmDialog.message}
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                id="confirm-dialog-cancel"
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="w-1/2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl py-3 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-98"
              >
                {confirmDialog.cancelText || 'Batal'}
              </button>
              <button
                id="confirm-dialog-btn"
                type="button"
                onClick={confirmDialog.onConfirm}
                className={`w-1/2 text-white rounded-xl py-3 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-98 ${
                  confirmDialog.theme === 'rose' ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-200' :
                  confirmDialog.theme === 'emerald' ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200' :
                  confirmDialog.theme === 'slate' ? 'bg-slate-700 hover:bg-slate-800 shadow-slate-200' :
                  'bg-pink-500 hover:bg-pink-600 shadow-pink-200'
                } shadow-md`}
              >
                {confirmDialog.confirmText || 'Lanjutkan'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
