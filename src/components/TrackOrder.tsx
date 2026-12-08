/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Search, MapPin, Calendar, Clock, DollarSign, Package, CheckCircle, 
  CreditCard, ShoppingBag, Truck, CheckCheck, Copy, Share2, UploadCloud, FileText, Check, ExternalLink,
  Receipt, Printer, MessageSquare, Info
} from 'lucide-react';
import { TrackingStatus, statusLabels, categoryLabels } from '../types';
import { PAYMENT_DETAILS } from '../../shared/payment';

const STATUS_ORDER = [
  TrackingStatus.PENDING_CONFIRMATION,
  TrackingStatus.AWAITING_APPROVAL,
  TrackingStatus.AWAITING_PAYMENT,
  TrackingStatus.PAYMENT_VERIFICATION,
  TrackingStatus.PROCESSING,
  TrackingStatus.SHIPPED,
  TrackingStatus.COMPLETED,
];

const STATUS_METADATA = [
  {
    status: TrackingStatus.PENDING_CONFIRMATION,
    label: 'Konfirmasi Admin',
    est: 'Pemeriksaan produk',
    icon: Search,
  },
  {
    status: TrackingStatus.AWAITING_APPROVAL,
    label: 'Persetujuan Penawaran',
    est: 'Pilih setuju atau tolak',
    icon: Info,
  },
  {
    status: TrackingStatus.AWAITING_PAYMENT,
    label: 'Menunggu Pembayaran',
    est: 'Bayar setelah setuju',
    icon: CreditCard,
  },
  {
    status: TrackingStatus.PAYMENT_VERIFICATION,
    label: 'Verifikasi Pembayaran',
    est: 'Pemeriksaan admin',
    icon: CheckCircle,
  },
  {
    status: TrackingStatus.PROCESSING,
    label: 'Diproses',
    est: 'Pesanan disiapkan',
    icon: ShoppingBag,
  },
  {
    status: TrackingStatus.SHIPPED,
    label: 'Sedang Dikirim',
    est: 'Kurir lokal: 1-3 hari kerja',
    icon: Package,
  },
  {
    status: TrackingStatus.COMPLETED,
    label: 'Pesanan Selesai',
    est: 'Tiba di tangan Anda',
    icon: CheckCheck,
  },
];

const formatIndonesianDate = (isoString: string) => {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    const months = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const day = d.getDate();
    const month = months[d.getMonth()];
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${day} ${month} ${year}, ${hours}:${minutes}`;
  } catch (e) {
    return isoString;
  }
};

interface OrderTimelineProps {
  orderCode: string;
}

export default function TrackOrder({ orderCode }: OrderTimelineProps) {
  const [code, setCode] = useState(orderCode || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderData, setOrderData] = useState<{
    order: any;
    history: any[];
  } | null>(null);

  // States for enhanced payment receipt, logistics note & sharing
  const [receiptFile, setReceiptFile] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [uploadedSuccess, setUploadedSuccess] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [copiedResi, setCopiedResi] = useState(false);
  const [copiedTrackCode, setCopiedTrackCode] = useState(false);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);
  const [copiedInvoice, setCopiedInvoice] = useState(false);
  const [offerActionLoading, setOfferActionLoading] = useState(false);
  const [offerActionError, setOfferActionError] = useState<string | null>(null);

  useEffect(() => {
    try {
      setIsInIframe(window.self !== window.top);
    } catch (e) {
      setIsInIframe(true);
    }
  }, []);

  const handleCopyInvoiceText = () => {
    if (!orderData) return;
    const invoiceTotal = Number(orderData.order.final_total ?? orderData.order.estimated_total ?? orderData.order.total_price ?? 0);
    const itemsText = `${orderData.order.product} (x${orderData.order.current_offer?.quantity || orderData.order.quantity}) - Rp ${invoiceTotal.toLocaleString('id-ID')}`;
    const paymentStatusLabel = orderData.order.payment_status === 'verified' ? 'Pembayaran terverifikasi' : orderData.order.payment_status === 'submitted' ? 'Menunggu verifikasi pembayaran' : orderData.order.payment_status === 'rejected' ? 'Bukti ditolak, unggah ulang' : orderData.order.status === TrackingStatus.AWAITING_PAYMENT ? 'Menunggu pembayaran' : 'Belum ditagihkan';
    const txt = `📋 STRUK BELANJA JASTIP byDSI\n` +
                `===============================\n` +
                `Kode Pesanan: ${orderData.order.order_code}\n` +
                `Tanggal: ${new Date(orderData.order.created_at).toLocaleString('id-ID')}\n` +
                `Produk: ${itemsText}\n` +
                `Total Penawaran: Rp ${invoiceTotal.toLocaleString('id-ID')}\n` +
                `Status Pembayaran: ${paymentStatusLabel}\n` +
                `===============================`;
    navigator.clipboard.writeText(txt);
    setCopiedInvoice(true);
    setTimeout(() => setCopiedInvoice(false), 2000);
  };

  const handleSearch = async (e?: React.FormEvent, isBackground = false) => {
    if (e) e.preventDefault();
    if (!code.trim()) return;

    if (!isBackground) setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/orders/track/private', {
        headers: { 'X-Tracking-Token': code.trim() }
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal menemukan kode pelacakan.');
      }
      const data = await res.json();
      setOrderData(data);
      if (!isBackground) {
        setReceiptFile(null);
        setUploadedSuccess(false);
      }
    } catch (err: any) {
      if (!isBackground) {
        setOrderData(null);
        setError(err.message || 'Riwayat pelacakan tidak ditemukan untuk kode ini.');
      }
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  const handleOfferResponse = async (decision: 'accept' | 'decline') => {
    const order = orderData?.order;
    if (!order?.current_offer?.id) return;
    setOfferActionLoading(true);
    setOfferActionError(null);
    try {
      const res = await fetch(`/api/orders/${order.id}/respond-offer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Tracking-Token': code.trim() },
        body: JSON.stringify({ offer_id: order.current_offer.id, decision })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Jawaban penawaran gagal disimpan.');
      await handleSearch();
    } catch (err: any) {
      setOfferActionError(err.message || 'Jawaban penawaran gagal disimpan.');
    } finally {
      setOfferActionLoading(false);
    }
  };

  const handleCancelOrder = async () => {
    const order = orderData?.order;
    if (!order) return;
    if (!window.confirm('Batalkan permintaan jastip ini? Pesanan tidak dapat dilanjutkan setelah dibatalkan.')) return;
    setOfferActionLoading(true);
    setOfferActionError(null);
    try {
      const res = await fetch(`/api/orders/${order.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Tracking-Token': code.trim() },
        body: JSON.stringify({ reason: 'Customer requested cancellation.' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Pesanan tidak dapat dibatalkan.');
      await handleSearch();
    } catch (err: any) {
      setOfferActionError(err.message || 'Pesanan tidak dapat dibatalkan.');
    } finally {
      setOfferActionLoading(false);
    }
  };

  const handleCopyResi = (resi: string) => {
    navigator.clipboard.writeText(resi);
    setCopiedResi(true);
    setTimeout(() => setCopiedResi(false), 2500);
  };

  const handleCopyTrackCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedTrackCode(true);
    setTimeout(() => setCopiedTrackCode(false), 2500);
  };

  const handleShareOrder = () => {
    if (!orderData) return;
    const isDev = window.location.hostname === 'localhost';
    const domain = isDev ? 'http://localhost:3000' : window.location.origin;
    const trackingUrl = `${domain}/#track=${encodeURIComponent(code.trim())}`;
    
    const text = `Halo! Saya baru saja melakukan pre-order produk premium di Jastip byDSI Sourcing Hub ✨\n\n` +
                 `📦 *Detail Pesanan:* \n` +
                 `• Kode Pesanan: ${orderData.order.order_code}\n` +
                 `• Produk: ${orderData.order.product}\n` +
                 `• Jumlah: ${orderData.order.quantity} pcs\n` +
                 `• ${orderData.order.final_total ? 'Total penawaran' : 'Estimasi awal (bukan tagihan)'}: Rp ${Number(orderData.order.final_total ?? orderData.order.estimated_total ?? orderData.order.total_price).toLocaleString('id-ID')}\n` +
                 `• Status: ${statusLabels[orderData.order.status as TrackingStatus] || orderData.order.status}\n\n` +
                 `Lacak perjalanan rilis eksklusif ini dari luar negeri melalui jastip-bydsi tracker di sini:\n${trackingUrl}`;
                 
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  };

  const compressImage = (base64Str: string, callback: (compressed: string) => void) => {
    const img = new Image();
    img.src = base64Str;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;
      const max_size = 1000; // 1000px is clear, easily readable, and lightweight
      if (width > height) {
        if (width > max_size) {
          height *= max_size / width;
          width = max_size;
        }
      } else {
        if (height > max_size) {
          width *= max_size / height;
          height = max_size;
        }
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, width, height);
        // Compress as JPEG to quality 0.70 (very sharp, but extreme file size savings)
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.70);
        callback(compressedDataUrl);
      } else {
        callback(base64Str);
      }
    };
    img.onerror = () => {
      callback(base64Str);
    };
  };

  const handleReceiptChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReceiptError(null);
    
    // Check original size warning (will be compressed anyway)
    if (file.size > 10 * 1024 * 1024) {
      setReceiptError("Ukuran berkas Anda terlalu besar untuk diproses. Silakan pilih file di bawah 10MB.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      compressImage(reader.result as string, (compressed) => {
        setReceiptFile(compressed);
      });
    };
    reader.readAsDataURL(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = () => {
    setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    setReceiptError(null);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    if (!file.type.match('image.*')) {
      setReceiptError("Anda hanya diperbolehkan mengunggah file gambar (bukti transfer screenshot).");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setReceiptError("Ukuran berkas Anda terlalu besar untuk diproses. Silakan pilih file di bawah 10MB.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      compressImage(reader.result as string, (compressed) => {
        setReceiptFile(compressed);
      });
    };
    reader.readAsDataURL(file);
  };

  const handleReceiptUpload = async () => {
    if (!receiptFile || !orderData) return;
    setUploadingReceipt(true);
    setReceiptError(null);
    try {
      const [metadata, encoded] = receiptFile.split(',', 2);
      const mimeType = /^data:(image\/(?:jpeg|png|webp));base64$/.exec(metadata)?.[1];
      if (!mimeType || !encoded) {
        throw new Error('Format bukti pembayaran tidak valid.');
      }
      const binary = atob(encoded);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const receiptBlob = new Blob([bytes], { type: mimeType });
      if (receiptBlob.size > 4 * 1024 * 1024) {
        throw new Error('Ukuran bukti pembayaran maksimal 4 MB.');
      }

      const res = await fetch(`/api/orders/${orderData.order.id}/receipt`, {
        method: 'POST',
        headers: {
          'Content-Type': mimeType,
          'X-Tracking-Token': code.trim()
        },
        body: receiptBlob
      });
      
      if (!res.ok) {
        const errRes = await res.json();
        throw new Error(errRes.error || 'Gagal mengirim bukti transfer');
      }
      
      setUploadedSuccess(true);
      setReceiptFile(null);
      // Re-trigger search to update state with receipt link
      await handleSearch();
    } catch (err: any) {
      setReceiptError(err.message || 'Gagal mengirim file bukti transfer.');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handlePrint = async () => {
    const printWindow = window.open('about:blank', '_blank');
    if (!printWindow) {
      setError('Izinkan pop-up browser untuk membuka struk.');
      return;
    }

    try {
      const res = await fetch('/api/orders/print/private', {
        headers: { 'X-Tracking-Token': code.trim() }
      });
      if (!res.ok) {
        throw new Error('Struk tidak dapat dibuka. Muat ulang data pelacakan lalu coba kembali.');
      }
      printWindow.document.open();
      printWindow.document.write(await res.text());
      printWindow.document.close();
    } catch (error) {
      printWindow.close();
      setError(error instanceof Error ? error.message : 'Gagal membuka struk.');
    }
  };

  React.useEffect(() => {
    if (orderCode) {
      setCode(orderCode);
      // Give a tiny timeout so mounting processes finish
      const delay = setTimeout(() => {
        handleSearch();
      }, 100);
      return () => clearTimeout(delay);
    }
  }, [orderCode]);

  React.useEffect(() => {
    if (!orderData?.order?.order_code) return;

    const interval = setInterval(() => {
      handleSearch(undefined, true);
    }, 60000);

    return () => clearInterval(interval);
  }, [orderData?.order?.order_code]);

  // Map status to visual accents and icons in Indonesian
  const getStatusNode = (status: TrackingStatus) => {
    const copy: Record<TrackingStatus, { color: string; dotColor: string; icon: React.ReactNode; title: string; desc: string }> = {
      [TrackingStatus.PENDING_CONFIRMATION]: { color: 'text-amber-600 bg-amber-50 border-amber-200', dotColor: 'bg-amber-500', icon: <Search className="w-5 h-5" />, title: 'Menunggu Konfirmasi Admin', desc: 'Admin sedang memeriksa ketersediaan produk dan harga aktual.' },
      [TrackingStatus.AWAITING_APPROVAL]: { color: 'text-blue-600 bg-blue-50 border-blue-200', dotColor: 'bg-blue-500', icon: <Info className="w-5 h-5" />, title: 'Menunggu Persetujuan Penawaran', desc: 'Tinjau rincian penawaran, lalu setujui atau tolak.' },
      [TrackingStatus.AWAITING_PAYMENT]: { color: 'text-amber-600 bg-amber-50 border-amber-200', dotColor: 'bg-amber-500', icon: <CreditCard className="w-5 h-5" />, title: 'Menunggu Pembayaran', desc: 'Penawaran telah disetujui. Silakan lakukan pembayaran sesuai total final.' },
      [TrackingStatus.PAYMENT_VERIFICATION]: { color: 'text-indigo-600 bg-indigo-50 border-indigo-200', dotColor: 'bg-indigo-500', icon: <CheckCircle className="w-5 h-5" />, title: 'Verifikasi Pembayaran', desc: 'Bukti pembayaran sudah dikirim dan sedang diperiksa admin.' },
      [TrackingStatus.PROCESSING]: { color: 'text-teal-600 bg-teal-50 border-teal-200', dotColor: 'bg-teal-500', icon: <ShoppingBag className="w-5 h-5" />, title: 'Pesanan Diproses', desc: 'Pembayaran terverifikasi dan pesanan sedang disiapkan.' },
      [TrackingStatus.SHIPPED]: { color: 'text-rose-600 bg-rose-50 border-rose-200', dotColor: 'bg-rose-500', icon: <Truck className="w-5 h-5" />, title: 'Pesanan Dikirim', desc: 'Pesanan telah diserahkan kepada kurir.' },
      [TrackingStatus.COMPLETED]: { color: 'text-emerald-600 bg-emerald-50 border-emerald-200', dotColor: 'bg-emerald-500', icon: <CheckCheck className="w-5 h-5" />, title: 'Pesanan Selesai', desc: 'Pesanan telah diterima. Terima kasih telah menggunakan Jastip byDSI.' },
      [TrackingStatus.CANCELLED]: { color: 'text-slate-600 bg-slate-50 border-slate-200', dotColor: 'bg-slate-500', icon: <Info className="w-5 h-5" />, title: 'Pesanan Dibatalkan', desc: orderData?.order?.cancel_reason || 'Pesanan ini telah dibatalkan.' },
    };
    return copy[status];
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8">
      {/* Title Header */}
      <div className="text-center mb-10">
        <h2 className="text-3xl font-extralight tracking-widest text-slate-800 uppercase mb-2">Lacak Pesanan Anda</h2>
        <div className="w-16 h-0.5 bg-pink-300 mx-auto mb-4"></div>
        <p className="text-sm font-light text-slate-500 max-w-md mx-auto">
          Masukkan kode konfirmasi pemesanan pre-order butik Anda untuk memantau perjalanan produk impian Anda dari luar negeri.
        </p>
      </div>

      {/* Input Form */}
      <form onSubmit={handleSearch} className="mb-10 max-w-md mx-auto">
        <div className="relative flex rounded-full shadow-sm bg-white overflow-hidden border border-pink-100 p-1 focus-within:border-pink-300 focus-within:ring-2 focus-within:ring-pink-200 transition-all duration-300">
          <input
            id="order-search-input"
            type="text"
            placeholder="Tempel token pelacakan"
            className="w-full pl-5 pr-4 py-3 bg-transparent text-sm focus:outline-none tracking-widest text-slate-700 placeholder-slate-300 font-medium"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button
            id="order-search-button"
            type="submit"
            disabled={loading}
            className="bg-gradient-to-r from-pink-400 to-pink-500 hover:from-pink-500 hover:to-pink-600 text-white rounded-full px-5 py-2 text-xs uppercase font-semibold tracking-wider flex items-center gap-2 transition-all cursor-pointer shadow"
          >
            {loading ? 'Mencari...' : <><Search className="w-3.5 h-3.5" /> Lacak</>}
          </button>
        </div>
      </form>

      {/* Error View */}
      {error && (
        <div className="bg-red-50 text-red-600 border border-red-100 text-sm text-center py-5 px-6 rounded-2xl max-w-md mx-auto mb-10 shadow-sm animate-fade-in">
          <p className="font-medium mb-1">Pencarian Tidak Ditemukan</p>
          <p className="font-light text-xs text-red-500">{error}</p>
        </div>
      )}

      {/* Tracking Data results */}
      {orderData && (() => {
        const currentStatus = orderData.order.status as TrackingStatus;
        const currentIndex = currentStatus === TrackingStatus.CANCELLED ? 0 : (STATUS_ORDER.indexOf(currentStatus) !== -1 ? STATUS_ORDER.indexOf(currentStatus) : 0);

        return (
          <div className="space-y-8 animate-fade-in">
            {/* Visual Stepper Section */}
            <div className="bg-white border border-pink-50/60 rounded-3xl p-6 md:p-8 shadow-sm">
              <h4 className="text-sm font-bold tracking-widest uppercase text-slate-800 mb-8 flex items-center gap-2">
                <Clock className="w-4 h-4 text-pink-400" /> Progres Pelacakan Pesanan
              </h4>

              {/* Desktop Horizontal Stepper */}
              <div className="hidden md:block relative pb-4">
                {/* Background active tracking line */}
                <div className="absolute top-5 left-[7.14%] right-[7.14%] h-1 bg-slate-100 rounded-full">
                  <div 
                    className="h-full bg-gradient-to-r from-pink-400 to-pink-500 rounded-full transition-all duration-700 ease-out"
                    style={{ width: `${(currentIndex / (STATUS_ORDER.length - 1)) * 100}%` }}
                  ></div>
                </div>

                <div className="flex justify-between items-start relative z-10">
                  {STATUS_METADATA.map((meta, idx) => {
                    const isCompleted = idx < currentIndex;
                    const isActive = idx === currentIndex;
                    const isUpcoming = idx > currentIndex;
                    const IconComponent = meta.icon;

                    return (
                      <div key={meta.status} className="flex-1 flex flex-col items-center text-center">
                        {/* Circle Wrapper */}
                        <div 
                          className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all duration-500 shadow-sm ${
                            isCompleted 
                              ? 'bg-emerald-500 border-emerald-500 text-white' 
                              : isActive 
                                ? 'bg-gradient-to-br from-pink-500 to-rose-500 border-pink-400 text-white ring-4 ring-pink-100 animate-pulse-slow' 
                                : 'bg-white border-slate-200 text-slate-400'
                          }`}
                        >
                          {isCompleted ? (
                            <Check className="w-5 h-5 stroke-[3]" />
                          ) : (
                            <IconComponent className="w-4.5 h-4.5" />
                          )}
                        </div>

                        {/* Label */}
                        <span className={`text-[11px] font-bold mt-3 leading-tight transition-colors duration-300 max-w-[110px] ${
                          isActive 
                            ? 'text-pink-600 font-extrabold' 
                            : isCompleted 
                              ? 'text-slate-700 font-semibold' 
                              : 'text-slate-400 font-medium'
                        }`}>
                          {meta.label}
                        </span>

                        {/* Estimation */}
                        <span className="text-[9px] text-slate-400 font-light mt-1 max-w-[95px] leading-normal font-sans">
                          {meta.est}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Mobile Vertical Stepper */}
              <div className="block md:hidden relative pl-4 py-2">
                {/* Background line */}
                <div className="absolute left-[15px] top-4 bottom-4 w-1 bg-slate-100 rounded-full">
                  <div 
                    className="w-1 bg-pink-400 rounded-full transition-all duration-700 ease-out"
                    style={{ height: `${(currentIndex / (STATUS_ORDER.length - 1)) * 100}%` }}
                  ></div>
                </div>

                <div className="flex flex-col gap-6">
                  {STATUS_METADATA.map((meta, idx) => {
                    const isCompleted = idx < currentIndex;
                    const isActive = idx === currentIndex;
                    const isUpcoming = idx > currentIndex;
                    const IconComponent = meta.icon;

                    return (
                      <div key={meta.status} className="flex items-start gap-4 relative z-10">
                        {/* Stepper Circle */}
                        <div 
                          className={`w-8 h-8 rounded-full flex items-center justify-center border-2 shrink-0 transition-all duration-500 shadow-sm ${
                            isCompleted 
                              ? 'bg-emerald-500 border-emerald-500 text-white' 
                              : isActive 
                                ? 'bg-gradient-to-br from-pink-500 to-rose-500 border-pink-400 text-white ring-4 ring-pink-100' 
                                : 'bg-white border-slate-200 text-slate-400'
                          }`}
                        >
                          {isCompleted ? (
                            <Check className="w-4 h-4 stroke-[3]" />
                          ) : (
                            <IconComponent className="w-3.5 h-3.5" />
                          )}
                        </div>

                        {/* Content */}
                        <div className="flex flex-col pt-0.5">
                          <span className={`text-xs font-bold leading-tight ${
                            isActive 
                              ? 'text-pink-600 font-extrabold' 
                              : isCompleted 
                                ? 'text-slate-700 font-semibold' 
                                : 'text-slate-400 font-medium'
                          }`}>
                            {meta.label}
                          </span>
                          <span className="text-[10px] text-slate-400 font-light mt-0.5 font-sans">
                            {meta.est}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              
              {/* Order Details Column */}
              <div className="md:col-span-1 space-y-6">
                <div className="bg-white border border-pink-50 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between items-start mb-6">
                      <div>
                        <span className="text-[10px] uppercase font-bold tracking-widest text-pink-400 font-mono">Referensi Pesanan</span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <h3 className="text-xl font-bold text-slate-800 tracking-wider font-mono">{orderData.order.order_code}</h3>
                          <button
                            id="copy-track-code-btn"
                            type="button"
                            onClick={() => handleCopyTrackCode(code.trim())}
                            className={`p-1 text-slate-400 hover:text-pink-500 hover:bg-pink-50 rounded-lg transition-all cursor-pointer`}
                            title="Salin token pelacakan"
                          >
                            {copiedTrackCode ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <p className="mt-1 break-all text-[9px] text-slate-400 font-mono">Token privat: {code.trim()}</p>
                      </div>
                      <span className="text-xs bg-pink-50 text-pink-600 border border-pink-100 px-3 py-1 rounded-full font-semibold">
                        {statusLabels[orderData.order.status as TrackingStatus] || orderData.order.status}
                      </span>
                    </div>

                    <div className="space-y-4 border-t border-slate-50 pt-4 text-slate-700">
                      <div>
                        <span className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1 font-mono">Koleksi Pilihan</span>
                        <p className="text-sm font-medium text-slate-800">{orderData.order.product}</p>
                        <p className="text-xs font-light text-slate-400 mt-0.5">Jumlah: {orderData.order.quantity} buah</p>
                      </div>

                    </div>
                  </div>

                  <div className="border-t border-slate-50 pt-5 mt-6 flex flex-col gap-3">
                    <div>
                      <span className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-1 font-mono">{orderData.order.final_total != null ? 'Total Penawaran Final' : 'Estimasi Awal (Bukan Tagihan)'}</span>
                      <p className="text-2xl font-semibold text-rose-500 tracking-wide font-mono">
                        Rp {Number(orderData.order.final_total ?? orderData.order.estimated_total ?? orderData.order.total_price).toLocaleString('id-ID')}
                      </p>
                      <p className="text-[10px] font-light text-slate-400 mt-1">
                        Dipesan tanggal: {formatIndonesianDate(orderData.order.created_at)}
                      </p>
                    </div>

                    <button
                      id="view-struk-belanja-btn"
                      type="button"
                      onClick={() => setShowInvoiceModal(true)}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/60 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-2xs active:scale-98"
                    >
                      <Receipt className="w-3.5 h-3.5 text-pink-500" /> Lihat Struk / Invoice
                    </button>
                  </div>
                </div>

                {/* WA Sharing Action Item */}
                <div className="bg-gradient-to-br from-pink-500 to-rose-500 text-white rounded-2xl p-6 shadow-sm">
                  <h5 className="font-semibold text-sm mb-1 flex items-center gap-1.5 leading-snug">
                    <Share2 className="w-4 h-4 text-white" /> Bagikan info preorder
                  </h5>
                  <p className="text-[11px] text-pink-100 font-light mb-4 leading-relaxed">
                    Bagikan kode pelacakan dan status perolehan Anda ke teman atau keluarga Anda secara instan di WhatsApp.
                  </p>
                  <button 
                    id="share-order-wa-btn"
                    onClick={handleShareOrder}
                    className="w-full flex items-center justify-center gap-2 bg-white text-rose-500 hover:bg-neutral-50 active:scale-98 transition-all py-3 rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer shadow-sm"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Bagikan Pesanan
                  </button>
                </div>
              </div>

              {/* Timeline & Custom Note Tracking Column */}
              <div className="md:col-span-2 space-y-6">
                <div className="bg-white border border-pink-50 rounded-2xl p-6 md:p-8 shadow-sm">
                  <h4 className="text-sm font-bold tracking-widest uppercase text-slate-800 mb-6 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-pink-400" /> Riwayat Status Pelacakan
                  </h4>

                  <div className="relative pl-6 border-l-2 border-pink-100 space-y-8 pb-4">
                    {orderData.history.map((step: any, index: number) => {
                      const nodeInfo = getStatusNode(step.status as TrackingStatus);
                      const isLatest = index === orderData.history.length - 1;
                      
                      return (
                        <div key={step.id || index} className="relative group animate-fade-in">
                          {/* Ring dot marker on the line */}
                          <div className={`absolute -left-[33px] top-1 w-4 h-4 rounded-full border-2 border-white ${nodeInfo.dotColor} shadow-md`}></div>
                          
                          <div className={`p-4 rounded-xl border transition-all duration-300 ${isLatest ? 'bg-gradient-to-r from-pink-50/40 to-transparent border-pink-100 shadow-sm' : 'bg-transparent border-slate-50 hover:bg-slate-50/50'}`}>
                            <div className="flex items-start md:items-center justify-between gap-4 flex-col md:flex-row mb-2">
                              <div className="flex items-center gap-2.5">
                                <div className={`p-1.5 rounded-lg border ${nodeInfo.color}`}>
                                  {nodeInfo.icon}
                                </div>
                                <span className="font-semibold text-slate-800 text-sm tracking-wide">
                                  {nodeInfo.title}
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-500 bg-slate-50 px-2.5 py-1 rounded-full font-mono font-medium">
                                {formatIndonesianDate(step.updated_at)}
                              </span>
                            </div>
                            <p className="text-xs font-light text-slate-500 leading-relaxed md:pl-10">
                              {nodeInfo.desc}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Logistics tracking details (Resi & live note) inside "Sistem Notifikasi Alur Logistik Detail" */}
                  {orderData.order.resi_number && (
                    <div className="mt-6 border-t border-slate-100 pt-6 space-y-4">
                      {orderData.order.resi_number && (
                        <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <span className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-0.5 font-mono">Nomor Resi Domestik</span>
                            <p className="text-xs font-light text-slate-500">Nomor pelacakan resmi untuk pengiriman kurir lokal Anda:</p>
                            <p className="font-mono text-sm font-semibold text-slate-800 tracking-wider mt-1">{orderData.order.resi_number}</p>
                          </div>
                          <button
                            id="copy-resi-btn"
                            type="button"
                            onClick={() => handleCopyResi(orderData.order.resi_number)}
                            className={`flex items-center justify-center gap-1.5 px-4 py-2 cursor-pointer border rounded-full text-xs font-semibold uppercase tracking-wider transition-all shadow-2xs ${copiedResi ? 'bg-emerald-50 border-emerald-200 text-emerald-600' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                          >
                            {copiedResi ? (
                              <><Check className="w-3.5 h-3.5" /> Berhasil Disalin</>
                            ) : (
                              <><Copy className="w-3.5 h-3.5" /> Salin Resi</>
                            )}
                          </button>
                        </div>
                      )}

                    </div>
                  )}
                </div>

                <div className="bg-white border border-pink-50 rounded-2xl p-6 md:p-8 shadow-sm space-y-5">
                  <h4 className="text-sm font-bold tracking-widest uppercase text-slate-800">Tahap Pesanan</h4>
                  {offerActionError && <p role="alert" className="text-sm text-red-600 bg-red-50 p-3 rounded-xl">{offerActionError}</p>}
                  {orderData.order.status === TrackingStatus.PENDING_CONFIRMATION && <div className="space-y-3"><p className="text-sm text-slate-600">Permintaan diterima. Admin sedang memeriksa ketersediaan dan harga aktual. Harga katalog hanya estimasi.</p><button disabled={offerActionLoading} onClick={handleCancelOrder} className="px-4 py-2 rounded-lg border text-sm">Batalkan permintaan</button></div>}
                  {orderData.order.status === TrackingStatus.AWAITING_APPROVAL && orderData.order.current_offer && <div className="space-y-4 text-sm"><p>Admin menawarkan harga final berikut. Pembayaran belum diperlukan sampai kamu menyetujuinya.</p><div className="rounded-xl bg-slate-50 p-4 space-y-2"><p>{orderData.order.product} × {orderData.order.current_offer.quantity}</p><p>Harga aktual: Rp {Number(orderData.order.current_offer.actual_unit_price).toLocaleString('id-ID')} / unit</p><p>Biaya jastip: Rp {Number(orderData.order.current_offer.jastip_fee).toLocaleString('id-ID')}</p><p>Biaya tambahan: Rp {Number(orderData.order.current_offer.additional_fee).toLocaleString('id-ID')}</p><p className="font-bold text-rose-600">Total final: Rp {Number(orderData.order.current_offer.final_total).toLocaleString('id-ID')}</p>{orderData.order.current_offer.notes && <p>Catatan: {orderData.order.current_offer.notes}</p>}</div><div className="flex gap-3"><button disabled={offerActionLoading} onClick={() => handleOfferResponse('accept')} className="flex-1 bg-emerald-600 text-white rounded-xl px-4 py-3">Setujui penawaran</button><button disabled={offerActionLoading} onClick={() => handleOfferResponse('decline')} className="flex-1 border border-rose-200 text-rose-600 rounded-xl px-4 py-3">Tolak</button></div></div>}
                  {orderData.order.status === TrackingStatus.AWAITING_PAYMENT && <div className="grid gap-5 md:grid-cols-2"><div className="font-mono bg-slate-50 border rounded-xl p-4 text-xs space-y-2"><p className="font-bold">DETAIL REKENING</p><p>{PAYMENT_DETAILS.bankName}</p><p>Rekening: {PAYMENT_DETAILS.accountNumber}</p><p>a/n {PAYMENT_DETAILS.accountName}</p><p className="font-bold text-rose-600">Total: Rp {Number(orderData.order.final_total).toLocaleString('id-ID')}</p>{orderData.order.payment_rejection_reason && <p className="text-red-600">Bukti sebelumnya ditolak: {orderData.order.payment_rejection_reason}</p>}</div><div className="space-y-3"><p className="text-sm">Unggah bukti pembayaran untuk diverifikasi admin.</p>{receiptError && <p className="text-sm text-red-600">{receiptError}</p>}<input type="file" accept="image/*" onChange={handleReceiptChange} />{receiptFile && <button disabled={uploadingReceipt} onClick={handleReceiptUpload} className="w-full bg-pink-500 text-white rounded-xl px-4 py-3">{uploadingReceipt ? 'Mengirim…' : 'Kirim bukti pembayaran'}</button>}</div></div>}
                  {orderData.order.status === TrackingStatus.PAYMENT_VERIFICATION && <p className="text-sm text-indigo-700">Bukti pembayaran telah diterima dan menunggu verifikasi admin.</p>}
                  {[TrackingStatus.PROCESSING, TrackingStatus.SHIPPED, TrackingStatus.COMPLETED].includes(orderData.order.status) && <p className="text-sm text-emerald-700">Pembayaran terverifikasi. {statusLabels[orderData.order.status as TrackingStatus]}</p>}
                  {orderData.order.status === TrackingStatus.CANCELLED && <p className="text-sm text-slate-600">Pesanan dibatalkan. {orderData.order.cancel_reason || ''}</p>}
                </div>
              </div>

            </div>
          </div>
        );
      })()}

      {/* MODAL: ELEGAN E-STRUK BELANJA & INVOICE */}
      {showInvoiceModal && orderData && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in print:bg-white print:p-0 print:absolute print:inset-0 font-sans">
          <div className="bg-white rounded-3xl p-6 md:p-8 w-full max-w-md border border-slate-100 shadow-2xl relative space-y-4 animate-scale-up print:border-none print:shadow-none print:p-0">
            {/* Header Actions */}
            <div className="flex justify-between items-center pb-3 border-b border-rose-50 print:hidden">
              <div className="text-left font-sans">
                <span className="text-[9px] tracking-widest font-extrabold text-pink-500 uppercase font-mono">Boutique Receipt Engine</span>
                <h3 className="text-sm font-bold text-slate-800">Struk Pembelian Resmi</h3>
              </div>
              <div className="flex items-center gap-2 font-sans">
                <button
                  id="print-struk-btn"
                  type="button"
                  onClick={() => void handlePrint()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer shadow-2xs"
                >
                  <Printer className="w-3.5 h-3.5" /> Cetak / PDF
                </button>
                <button
                  id="close-struk-btn"
                  type="button"
                  onClick={() => setShowInvoiceModal(false)}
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
                    <span className="font-semibold">{orderData.order.order_code}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>TANGGAL TRANSAKSI :</span>
                    <span>
                      {new Date(orderData.order.created_at).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric'
                      })} {new Date(orderData.order.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
                    </span>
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
                      <span className="font-medium text-slate-800">{orderData.order.product}</span>
                      <span className="font-semibold text-slate-800 shrink-0">
                        Rp {Number(orderData.order.final_total ?? orderData.order.estimated_total ?? orderData.order.total_price).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <div className="text-[9px] text-slate-400">
                      Qty: {orderData.order.current_offer?.quantity || orderData.order.quantity} × Rp {Number(orderData.order.current_offer?.actual_unit_price ?? orderData.order.estimated_unit_price ?? 0).toLocaleString('id-ID')}
                    </div>
                  </div>
                </div>

                <div className="w-full border-t border-dashed border-slate-300 my-2"></div>

                {/* Subtotals & Taxes */}
                <div className="space-y-1 text-[10px] text-slate-600">
                  <div className="flex justify-between">
                    <span>{orderData.order.current_offer ? 'HARGA ITEM :' : 'ESTIMASI KATALOG :'}</span>
                    <span>Rp {Number(orderData.order.current_offer ? orderData.order.current_offer.actual_unit_price * orderData.order.current_offer.quantity : orderData.order.estimated_total ?? orderData.order.total_price).toLocaleString('id-ID')}</span>
                  </div>
                  {orderData.order.current_offer && <>
                    <div className="flex justify-between"><span>BIAYA JASTIP :</span><span>Rp {Number(orderData.order.current_offer.jastip_fee).toLocaleString('id-ID')}</span></div>
                    <div className="flex justify-between"><span>BIAYA TAMBAHAN :</span><span>Rp {Number(orderData.order.current_offer.additional_fee).toLocaleString('id-ID')}</span></div>
                  </>}

                  <div className="w-full border-t border-slate-200 my-2"></div>

                  <div className="flex justify-between text-xs font-bold text-slate-800">
                    <span>{orderData.order.final_total != null ? 'TOTAL PENAWARAN :' : 'ESTIMASI (BUKAN TAGIHAN) :'}</span>
                    <span className="text-rose-600">Rp {Number(orderData.order.final_total ?? orderData.order.estimated_total ?? orderData.order.total_price).toLocaleString('id-ID')}</span>
                  </div>
                </div>

                <div className="w-full border-t border-dashed border-slate-300 my-2"></div>

                {/* PAYMENT STATUS MARK */}
                <div className="text-center py-2 border border-slate-300/50 rounded-xl bg-white/60 space-y-1">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 leading-none">STATUS TRANSAKSI</p>
                  {orderData.order.payment_status === 'verified' ? (
                    <span className="text-xs font-extrabold text-emerald-600 uppercase font-mono tracking-widest">● PEMBAYARAN TERVERIFIKASI</span>
                  ) : orderData.order.status === TrackingStatus.AWAITING_PAYMENT ? (
                    <span className="text-xs font-extrabold text-amber-500 uppercase font-mono tracking-widest animate-pulse">● MENUNGGU TRANSFER</span>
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
                    **{orderData.order.order_code}**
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

    </div>
  );
}
