/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Search, ShoppingBag, Sparkles, Filter, ChevronRight, Database, 
  AlertCircle, CheckCircle, RefreshCw, HelpCircle, X, SlidersHorizontal, 
  ArrowUpDown, Check, Trash2, Tag, Percent
} from 'lucide-react';
import { Product, CategoryType, categoryLabels } from '../types';

interface ProductCatalogProps {
  onSelectItem: (item: Product) => void;
}

const CATEGORIES: (CategoryType | 'All')[] = ['All', 'Stanley', 'Gift Set', 'Limited Edition', 'Tumbler Accessories'];

const CATEGORY_TABS_MAP: Record<CategoryType | 'All', string> = {
  'All': 'Semua',
  'Stanley': 'Stanley',
  'Gift Set': 'Paket Hadiah',
  'Limited Edition': 'Edisi Terbatas',
  'Tumbler Accessories': 'Aksesoris'
};

const SORT_OPTIONS = [
  { value: 'newest', label: 'Terbaru' },
  { value: 'price-asc', label: 'Harga: Termurah' },
  { value: 'price-desc', label: 'Harga: Termahal' },
  { value: 'name-asc', label: 'Nama: A - Z' }
];

export default function ProductCatalog({ onSelectItem }: ProductCatalogProps) {
  // --- Initialize states from URL Query String ---
  const [selectedCategory, setSelectedCategory] = useState<CategoryType | 'All'>(() => {
    const params = new URLSearchParams(window.location.search);
    const cat = params.get('category');
    return (cat as CategoryType | 'All') || 'All';
  });

  const [search, setSearch] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('search') || '';
  });

  const [minPrice, setMinPrice] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('minPrice') || '';
  });

  const [maxPrice, setMaxPrice] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('maxPrice') || '';
  });

  const [inStockOnly, setInStockOnly] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('inStockOnly') === 'true';
  });

  const [sortBy, setSortBy] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('sortBy') || 'newest';
  });

  // --- UI Layout states ---
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // --- Sync active filters with URL query parameters (preserving unrelated params such as ?track=) ---
  useEffect(() => {
    const queryParams = new URLSearchParams(window.location.search);
    if (selectedCategory !== 'All') queryParams.set('category', selectedCategory);
    else queryParams.delete('category');

    if (search.trim() !== '') queryParams.set('search', search);
    else queryParams.delete('search');

    if (minPrice.trim() !== '') queryParams.set('minPrice', minPrice);
    else queryParams.delete('minPrice');

    if (maxPrice.trim() !== '') queryParams.set('maxPrice', maxPrice);
    else queryParams.delete('maxPrice');

    if (inStockOnly) queryParams.set('inStockOnly', 'true');
    else queryParams.delete('inStockOnly');

    if (sortBy !== 'newest') queryParams.set('sortBy', sortBy);
    else queryParams.delete('sortBy');

    const newSearch = queryParams.toString();
    const newPath = newSearch ? `?${newSearch}` : window.location.pathname;
    window.history.replaceState(null, '', newPath);
  }, [selectedCategory, search, minPrice, maxPrice, inStockOnly, sortBy]);

  // --- Fetch Products function ---
  const fetchProducts = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    try {
      const queryParams = new URLSearchParams();
      if (selectedCategory !== 'All') {
        queryParams.append('category', selectedCategory);
      }
      if (search.trim() !== '') {
        queryParams.append('search', search);
      }
      if (minPrice.trim() !== '') {
        queryParams.append('minPrice', minPrice);
      }
      if (maxPrice.trim() !== '') {
        queryParams.append('maxPrice', maxPrice);
      }
      if (inStockOnly) {
        queryParams.append('inStockOnly', 'true');
      }
      if (sortBy !== 'newest') {
        queryParams.append('sortBy', sortBy);
      }

      const res = await fetch(`/api/products?${queryParams.toString()}`);
      const rawText = await res.text();
      let parsed: any = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = null;
      }
      if (!res.ok) {
        throw new Error(parsed?.error || `Gagal memuat produk dari server (HTTP ${res.status}).`);
      }
      setFetchError(null);
      setProducts(Array.isArray(parsed) ? parsed : []);
    } catch (err: any) {
      console.error('Error fetching boutique products:', err);
      if (!isBackground) {
        setFetchError(err?.message || 'Tidak dapat terhubung ke server katalog produk.');
      }
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  // --- Debounced fetch triggers ---
  useEffect(() => {
    const delayDebounce = setTimeout(() => {
      fetchProducts(false);
    }, 350); // Responsive debounce

    const interval = setInterval(() => {
      fetchProducts(true);
    }, 12000); // Soft real-time syncing

    return () => {
      clearTimeout(delayDebounce);
      clearInterval(interval);
    };
  }, [selectedCategory, search, minPrice, maxPrice, inStockOnly, sortBy]);

  // --- Helper to reset all active filters ---
  const handleResetFilters = () => {
    setSelectedCategory('All');
    setSearch('');
    setMinPrice('');
    setMaxPrice('');
    setInStockOnly(false);
    setSortBy('newest');
    setShowMobileFilters(false);
  };

  // --- Calculate total active advanced filters count ---
  const activeFiltersCount = [
    minPrice !== '',
    maxPrice !== '',
    inStockOnly
  ].filter(Boolean).length;

  // --- Quick price preset handler ---
  const applyPricePreset = (min: string, max: string) => {
    setMinPrice(min);
    setMaxPrice(max);
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-4 py-8">
      {/* Title Header */}
      <div className="text-center mb-8 animate-fade-in">
        <span className="text-[10px] tracking-[0.3em] font-bold text-pink-400 uppercase block mb-1">Koleksi Pilihan Istimewa</span>
        <h2 className="text-3xl font-extralight tracking-widest text-slate-800 uppercase mb-2">Katalog Kurasi Kami</h2>
        <div className="w-16 h-0.5 bg-pink-300 mx-auto mb-4"></div>
        <p className="text-xs font-light text-slate-500 max-w-md mx-auto leading-relaxed">
          Jelajahi koleksi tumbler Stanley original pilihan, paket hadiah cantik, dan aksesoris personal berkualitas tinggi.
        </p>
      </div>

      {/* Main Filter & Control Center */}
      <div className="bg-white border border-pink-50 p-4 rounded-3xl shadow-xs space-y-4 mb-8">
        {/* Core Controls: Search, Sorting, and Desktop Layout Toggle */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Category Tabs (Desktop: Scrollable horizontal tabs) */}
          <div className="hidden md:flex gap-1.5 p-1 bg-slate-50 border border-slate-100 rounded-2xl overflow-x-auto scrollbar-hide">
            {CATEGORIES.map((cat) => (
              <button
                id={`cat-btn-${cat.toLowerCase().replace(/\s+/g, '-')}`}
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-4 py-2 text-[11px] uppercase tracking-wider font-semibold rounded-xl transition-all cursor-pointer whitespace-nowrap ${selectedCategory === cat ? 'bg-white text-pink-500 shadow-xs border border-pink-100/20' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {CATEGORY_TABS_MAP[cat]}
              </button>
            ))}
          </div>

          {/* Core Right Controls */}
          <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3">
            {/* Search Input */}
            <div className="relative flex-1 max-w-md">
              <input
                id="catalog-search-input"
                type="text"
                placeholder="Cari produk impian Anda..."
                className="w-full pl-9 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:border-pink-300 focus:bg-white transition-all text-slate-700 placeholder-slate-300 font-medium"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Search className="absolute left-3.5 top-3 w-3.5 h-3.5 text-slate-300" />
              {search && (
                <button 
                  onClick={() => setSearch('')}
                  className="absolute right-3.5 top-3 text-slate-300 hover:text-slate-600 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Sorting Select */}
            <div className="relative min-w-[150px]">
              <select
                id="catalog-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="w-full pl-8 pr-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs text-slate-600 font-semibold focus:outline-none focus:border-pink-300 cursor-pointer appearance-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ArrowUpDown className="absolute left-3 top-3 w-3.5 h-3.5 text-slate-400" />
            </div>

            {/* Advanced Filters Button (Desktop) */}
            <button
              id="desktop-filter-toggle-btn"
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              className={`hidden md:flex items-center gap-2 px-4 py-2.5 border rounded-2xl text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${showAdvancedFilters || activeFiltersCount > 0 ? 'bg-pink-50 border-pink-200 text-pink-600' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filter</span>
              {activeFiltersCount > 0 && (
                <span className="bg-pink-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            {/* Filter Toggle (Mobile Button) */}
            <button
              id="mobile-filter-toggle-btn"
              onClick={() => setShowMobileFilters(true)}
              className="md:hidden flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-2xl text-xs font-bold text-slate-600 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filter & Kategori</span>
              {activeFiltersCount > 0 && (
                <span className="bg-pink-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full">
                  {activeFiltersCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Category Tabs (Mobile scrollable strip for quick access without opening drawer) */}
        <div className="md:hidden flex gap-1.5 p-1 bg-slate-50 border border-slate-100 rounded-2xl overflow-x-auto scrollbar-hide">
          {CATEGORIES.map((cat) => (
            <button
              id={`cat-mobile-strip-${cat.toLowerCase().replace(/\s+/g, '-')}`}
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 text-[10px] uppercase tracking-wider font-semibold rounded-xl transition-all whitespace-nowrap ${selectedCategory === cat ? 'bg-white text-pink-500 shadow-xs border border-pink-100/20' : 'text-slate-500'}`}
            >
              {CATEGORY_TABS_MAP[cat]}
            </button>
          ))}
        </div>

        {/* Desktop Collapsible Advanced Filters Section */}
        {showAdvancedFilters && (
          <div className="hidden md:block pt-4 border-t border-slate-100 animate-fade-in">
            <div className="grid grid-cols-3 gap-6">
              {/* Rentang Harga Filter */}
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">Rentang Harga (Rupiah)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    placeholder="Min"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs focus:outline-none focus:border-pink-300 text-slate-700"
                  />
                  <span className="text-slate-300 text-xs">—</span>
                  <input
                    type="number"
                    min="0"
                    placeholder="Max"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs focus:outline-none focus:border-pink-300 text-slate-700"
                  />
                </div>
                {/* Price Presets */}
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  <button
                    onClick={() => applyPricePreset('', '500000')}
                    className="text-[10px] text-slate-500 bg-slate-100 hover:bg-pink-50 hover:text-pink-600 px-2 py-1 rounded-lg transition-all"
                  >
                    &lt; 500rb
                  </button>
                  <button
                    onClick={() => applyPricePreset('500000', '1500000')}
                    className="text-[10px] text-slate-500 bg-slate-100 hover:bg-pink-50 hover:text-pink-600 px-2 py-1 rounded-lg transition-all"
                  >
                    500rb - 1.5jt
                  </button>
                  <button
                    onClick={() => applyPricePreset('1500000', '')}
                    className="text-[10px] text-slate-500 bg-slate-100 hover:bg-pink-50 hover:text-pink-600 px-2 py-1 rounded-lg transition-all"
                  >
                    &gt; 1.5jt
                  </button>
                </div>
              </div>

              {/* Stok / Ketersediaan Filter */}
              <div className="space-y-2 flex flex-col justify-center">
                <label className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block mb-1">Ketersediaan Barang</label>
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="w-4.5 h-4.5 text-pink-500 border-slate-200 rounded-lg focus:ring-pink-300 focus:ring-opacity-40 transition-all cursor-pointer"
                  />
                  <span className="text-xs text-slate-600 font-medium">Hanya produk Ready PO (Stok &gt; 0)</span>
                </label>
              </div>

              {/* Action Buttons */}
              <div className="flex items-end justify-end gap-3">
                {activeFiltersCount > 0 && (
                  <button
                    onClick={handleResetFilters}
                    className="flex items-center gap-1.5 px-4 py-2.5 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Bersihkan Filter</span>
                  </button>
                )}
                <button
                  onClick={() => setShowAdvancedFilters(false)}
                  className="px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-semibold uppercase tracking-wider hover:bg-slate-800 transition-all cursor-pointer"
                >
                  Terapkan
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Products Grid / States */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 animate-fade-in">
          <div className="w-10 h-10 border-3 border-pink-300 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-xs font-light text-slate-400 tracking-widest uppercase">Membuka katalog butik Jastip byDSI...</p>
        </div>
      ) : fetchError ? (
        <div className="w-full max-w-xl mx-auto py-14 px-6 bg-white border border-rose-100 rounded-3xl text-center space-y-4 shadow-xs">
          <div className="w-14 h-14 bg-rose-50 rounded-full flex items-center justify-center mx-auto text-rose-500">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h4 className="text-base font-semibold text-slate-800">Koneksi Database Katalog Bermasalah</h4>
            <p className="text-xs text-rose-500 max-w-md mx-auto leading-relaxed">{fetchError}</p>
          </div>
          <button
            type="button"
            onClick={() => fetchProducts(false)}
            className="px-6 py-3 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer shadow-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Muat Ulang Katalog
          </button>
        </div>
      ) : products.length === 0 ? (
        /* Dynamic "No Results" Friendly State */
        <div className="w-full max-w-xl mx-auto py-14 px-6 bg-white border border-dashed border-pink-100 rounded-3xl text-center space-y-5 shadow-xs animate-scale-up">
          <div className="w-16 h-16 bg-pink-50 rounded-full flex items-center justify-center mx-auto text-pink-400">
            <Sparkles className="w-8 h-8 animate-pulse" />
          </div>
          <div className="space-y-2">
            <h4 className="text-base font-semibold text-slate-700">Kurasi Jastip Tidak Ditemukan</h4>
            <p className="text-xs font-light text-slate-400 leading-relaxed max-w-md mx-auto">
              Maaf, tidak ada produk kurasi kami yang cocok dengan kata kunci atau filter aktif Anda saat ini. Kami terus memperbarui koleksi kami setiap hari.
            </p>
          </div>

          {/* Active Filters Summary Chips */}
          <div className="flex flex-wrap justify-center gap-1.5 max-w-sm mx-auto p-3 bg-slate-50/50 rounded-2xl border border-slate-100/40 text-[10px]">
            <span className="text-slate-400 font-light block w-full mb-1">Filter aktif:</span>
            {selectedCategory !== 'All' && (
              <span className="bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-lg font-medium">
                Kategori: {CATEGORY_TABS_MAP[selectedCategory]}
              </span>
            )}
            {search && (
              <span className="bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-lg font-medium">
                Cari: "{search}"
              </span>
            )}
            {minPrice && (
              <span className="bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-lg font-medium">
                Min: Rp {Number(minPrice).toLocaleString('id-ID')}
              </span>
            )}
            {maxPrice && (
              <span className="bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-lg font-medium">
                Max: Rp {Number(maxPrice).toLocaleString('id-ID')}
              </span>
            )}
            {inStockOnly && (
              <span className="bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-lg font-medium">
                Ready Stock
              </span>
            )}
            {!search && selectedCategory === 'All' && !minPrice && !maxPrice && !inStockOnly && (
              <span className="text-slate-400 italic">Tidak ada filter aktif</span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <button
              id="reset-all-filters-btn"
              onClick={handleResetFilters}
              className="px-6 py-3 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Atur Ulang Filter
            </button>
            <a
              href="https://wa.me/6285649059650?text=Halo%20Jastip%20byDSI,%20saya%20ingin%20request%20custom%20jastip%20produk%20spesifik..."
              target="_blank"
              rel="noopener noreferrer"
              className="px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              Request Jastip Khusus <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      ) : (
        /* Elegant Curated Product Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
          {products.map((p) => (
            <div
              key={p.id}
              className="group bg-white rounded-2xl overflow-hidden border border-pink-50 hover:border-pink-100/70 shadow-2xs hover:shadow-xs transition-all duration-300 flex flex-col justify-between animate-fade-in"
            >
              {/* Product Image Container with Hover Zoom */}
              <div className="relative overflow-hidden aspect-square bg-slate-50">
                <img
                  src={p.image}
                  alt={p.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition-all duration-500"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute top-4 left-4 flex gap-1.5 flex-col">
                  {/* Category Badge */}
                  <span className="text-[9px] uppercase font-bold tracking-widest bg-white/95 backdrop-blur-xs text-slate-700 px-2.5 py-1 rounded-full border border-slate-100/50 shadow-sm">
                    {categoryLabels[p.category] || p.category}
                  </span>
                  
                  {/* Stock Availability Badge */}
                  {p.stock === 0 ? (
                    <span className="text-[9px] uppercase font-bold tracking-widest bg-red-500 text-white px-2.5 py-1 rounded-full shadow-sm">
                      Habis Terjual
                    </span>
                  ) : p.stock <= 3 ? (
                    <span className="text-[9px] uppercase font-bold tracking-widest bg-amber-500 text-white px-2.5 py-1 rounded-full shadow-sm animate-pulse">
                      Sisa {p.stock} Slot!
                    </span>
                  ) : (
                    <span className="text-[9px] uppercase font-bold tracking-widest bg-emerald-50 text-emerald-600 border border-emerald-100 px-2.5 py-1 rounded-full shadow-sm">
                      Open PO / Pre-Order
                    </span>
                  )}
                </div>
              </div>

              {/* Product Info Description Card */}
              <div className="p-6 flex flex-col flex-1 justify-between">
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-slate-800 tracking-wide line-clamp-1 mb-1">{p.name}</h3>
                  <p className="text-[11px] font-light text-slate-400 tracking-normal line-clamp-2 leading-relaxed">
                    {p.description}
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between border-t border-slate-50 pt-4 mt-2">
                    <span className="text-xs font-light text-slate-400">Harga Jastip</span>
                    <span className="text-lg font-bold text-slate-800 tracking-wide">
                      Rp {p.price.toLocaleString('id-ID')}
                    </span>
                  </div>

                  <button
                    id={`order-btn-${p.id}`}
                    disabled={p.stock === 0}
                    onClick={() => onSelectItem(p)}
                    className={`w-full mt-4 flex items-center justify-center gap-2 py-3 rounded-xl text-xs uppercase font-semibold tracking-wider transition-all duration-300 cursor-pointer ${p.stock === 0 ? 'bg-slate-100 text-slate-400 border border-slate-100 cursor-not-allowed' : 'bg-pink-100/10 text-pink-600 border border-pink-200/50 hover:bg-gradient-to-r hover:from-pink-400 hover:to-pink-500 hover:text-white hover:border-transparent hover:shadow-xs'}`}
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    {p.stock === 0 ? 'Fully Reserved' : 'Secure Pre-Order'}
                    <ChevronRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* --- MOBILE FILTERS DRAWER MODAL --- */}
      {showMobileFilters && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-end md:hidden animate-fade-in">
          {/* Backdrop Click Closes */}
          <div className="absolute inset-0 cursor-pointer" onClick={() => setShowMobileFilters(false)}></div>
          
          {/* Drawer Sheet */}
          <div className="relative w-full max-w-xs bg-white h-full shadow-2xl flex flex-col justify-between animate-slide-left border-l border-slate-100">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-pink-500" />
                <h3 className="text-sm font-bold text-slate-800">Filter & Kategori</h3>
              </div>
              <button
                onClick={() => setShowMobileFilters(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-slate-100 text-slate-500 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Filters Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-6">
              {/* Categories */}
              <div className="space-y-2.5">
                <label className="text-[10px] uppercase tracking-wider font-extrabold text-slate-400 block">Kategori Butik</label>
                <div className="flex flex-col gap-1.5">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-wider text-left transition-all ${selectedCategory === cat ? 'bg-pink-50 text-pink-500 border border-pink-100/20' : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-transparent'}`}
                    >
                      <span>{CATEGORY_TABS_MAP[cat]}</span>
                      {selectedCategory === cat && <Check className="w-3.5 h-3.5 text-pink-500" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price Range */}
              <div className="space-y-2.5">
                <label className="text-[10px] uppercase tracking-wider font-extrabold text-slate-400 block">Rentang Harga (Rp)</label>
                <div className="grid grid-cols-2 gap-2">
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      placeholder="Min"
                      value={minPrice}
                      onChange={(e) => setMinPrice(e.target.value)}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-pink-300 text-slate-700 font-medium"
                    />
                  </div>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      placeholder="Max"
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(e.target.value)}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-pink-300 text-slate-700 font-medium"
                    />
                  </div>
                </div>
                {/* Mobile Price Presets */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    onClick={() => applyPricePreset('', '500000')}
                    className="text-[10px] text-slate-500 bg-slate-100 px-2 py-1.5 rounded-lg"
                  >
                    &lt; 500rb
                  </button>
                  <button
                    onClick={() => applyPricePreset('500000', '1500000')}
                    className="text-[10px] text-slate-500 bg-slate-100 px-2 py-1.5 rounded-lg"
                  >
                    500rb - 1.5jt
                  </button>
                  <button
                    onClick={() => applyPricePreset('1500000', '')}
                    className="text-[10px] text-slate-500 bg-slate-100 px-2 py-1.5 rounded-lg"
                  >
                    &gt; 1.5jt
                  </button>
                </div>
              </div>

              {/* Stock Checkbox */}
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-wider font-extrabold text-slate-400 block">Ketersediaan Stok</label>
                <label className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-100 rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="w-4.5 h-4.5 text-pink-500 border-slate-200 rounded-lg focus:ring-pink-300 focus:ring-opacity-40"
                  />
                  <span className="text-xs text-slate-600 font-semibold select-none">Hanya Produk Ready PO</span>
                </label>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="p-4 border-t border-slate-100 space-y-2 bg-slate-50/50">
              <button
                onClick={() => setShowMobileFilters(false)}
                className="w-full py-3 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-xs text-center block"
              >
                Terapkan Filter
              </button>
              {activeFiltersCount > 0 && (
                <button
                  onClick={handleResetFilters}
                  className="w-full py-2.5 border border-rose-100 text-rose-500 bg-white hover:bg-rose-50 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer text-center block"
                >
                  Atur Ulang ({activeFiltersCount})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

// Simple external icon if not present
function ExternalLink({ className }: { className?: string }) {
  return (
    <svg 
      className={className} 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      viewBox="0 0 24 24"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
    </svg>
  );
}
