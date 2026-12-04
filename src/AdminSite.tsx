import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  Clock3,
  Edit3,
  ExternalLink,
  Eye,
  ImagePlus,
  LayoutDashboard,
  LogOut,
  Package,
  Plus,
  Search,
  ShieldCheck,
  Tags,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

import { type Product } from './catalog';
import {
  fileToBase64,
  prepareImage,
  SUPPORTED_IMAGE_TYPES,
  validateImageFile,
} from './image-upload';

import './admin-site.css';

type ProductDraft = {
  name: string;
  category: string;
  description: string;
  image: string;
  price: string;
  featured: boolean;
  published: boolean;
  deleted: boolean;
};

type View = 'all' | 'published' | 'drafts' | 'archived';
type Category = { id: string; name: string; parent: 'women' | 'accessories'; product_count: number; thumbnail?: string | null };

const TOKEN_KEY = 'fida_admin_session';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const configurationError = !API_BASE_URL || !/^https?:\/\/[^/]+$/i.test(API_BASE_URL) ||
  API_BASE_URL === 'https://your-storefront-domain.example'
  ? 'Set VITE_API_BASE_URL to the FIDA storefront backend origin, then rebuild the admin site.'
  : '';

const STOREFRONT_URL = (
  import.meta.env.VITE_STOREFRONT_URL || API_BASE_URL
).trim().replace(/\/+$/, '');

const apiUrl = (path: string) =>
  `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;

const storefrontUrl = (path = '') =>
  `${STOREFRONT_URL}${
    path.startsWith('/') ? path : path ? `/${path}` : ''
  }`;

const productImageUrl = (image: string) =>
  image.startsWith('/') ? storefrontUrl(image) : image;

const categorySuggestions = [
  'Kurtis',
  'Lehengas',
  'Sarees',
  'Off Sarees',
  'Daily Wears',
  'Premium Abayas',
  'Wedding Collections',
  'Premium Collections',
  'Kids Collections',
  'Gowns',
  'Blouses',
  'Accessories',
];

const emptyDraft = (): ProductDraft => ({
  name: '',
  category: 'Lehengas',
  description: '',
  image: '',
  price: '',
  featured: false,
  published: true,
  deleted: false,
});

function toDraft(product?: Product): ProductDraft {
  if (!product) return emptyDraft();

  return {
    name: product.name,
    category: product.category,
    description: product.description,
    image: product.image,
    price: product.price,
    featured: product.featured === 1,
    published: product.published === 1,
    deleted: product.deleted === 1,
  };
}

function errorMessage(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}

async function readResponse<T>(response: Response, allowEmpty = false): Promise<T> {
  const body = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    if (response.ok) {
      if (!body.trim() && allowEmpty) return undefined as T;
      throw new Error('The FIDA API did not return JSON. Check the backend URL and deployment.');
    }
  }

  if (!response.ok) {
    if (response.status === 405) {
      throw new Error('The deployed FIDA API does not support this action (HTTP 405). Check the backend deployment.');
    }
    const detail = data && typeof data === 'object' && 'error' in data ? data.error : undefined;
    const message =
      typeof detail === 'string'
        ? detail
        : detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string'
          ? detail.message
          : response.status === 413
            ? 'This image is too large to upload. Choose a smaller photo.'
            : `The FIDA API request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return data as T;
}

function readList<T>(data: unknown, read: (item: unknown) => T, name: string) {
  if (!Array.isArray(data)) throw new Error(`The FIDA API did not return a list of ${name}.`);
  return data.map(read);
}

function normalizeFlag(value: unknown): number {
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
}

function readProduct(data: unknown): Product {
  const product = data as Partial<Product> | null;
  if (typeof product?.id !== 'string' || !product.id ||
      typeof product.name !== 'string' || typeof product.category !== 'string') {
    throw new Error('The FIDA API returned an invalid product.');
  }
  return {
    ...product,
    id: product.id,
    name: product.name,
    category: product.category,
    description: product.description ?? '',
    image: product.image ?? '',
    price: product.price ?? '',
    featured: normalizeFlag(product.featured),
    published: normalizeFlag(product.published),
    deleted: normalizeFlag(product.deleted),
  };
}

function readCategory(data: unknown): Category {
  const category = data as Partial<Category> | null;
  if (typeof category?.id !== 'string' || !category.id ||
      typeof category.name !== 'string' ||
      (category.parent !== 'women' && category.parent !== 'accessories')) {
    throw new Error('The FIDA API returned an invalid category.');
  }
  const productCount = Number(category.product_count ?? 0);
  if (!Number.isSafeInteger(productCount) || productCount < 0) {
    throw new Error('The FIDA API returned an invalid category product count.');
  }
  return {
    id: category.id,
    name: category.name,
    parent: category.parent,
    product_count: productCount,
    thumbnail: typeof category.thumbnail === 'string' && category.thumbnail.startsWith('/api/category-thumbnail?')
      ? category.thumbnail
      : category.thumbnail === null ? null : undefined,
  };
}

function AdminDialog({
  titleId,
  onDismiss,
  children,
  compact = false,
}: {
  titleId: string;
  onDismiss: () => void;
  children: ReactNode;
  compact?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={`admin-modal-backdrop${compact ? ' admin-confirm-backdrop' : ''}`}
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }}
      onMouseDown={event => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      {children}
    </dialog>
  );
}

export function AdminSite() {
  const [token, setToken] = useState(() =>
    typeof window === 'undefined'
      ? ''
      : sessionStorage.getItem(TOKEN_KEY) || '',
  );

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(configurationError);
  const [loginBusy, setLoginBusy] = useState(false);

  function clearSession(expiredToken: string, message: string) {
    if (sessionStorage.getItem(TOKEN_KEY) !== expiredToken) return;
    sessionStorage.removeItem(TOKEN_KEY);
    setError(message);
    setToken('');
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginBusy || configurationError) return;
    setLoginBusy(true);
    setError('');

    try {
      const response = await fetch(apiUrl('/api/admin/login'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ username, password }),
        cache: 'no-store',
      });

      const result = await readResponse<{ token: string }>(
        response,
      );

      if (typeof result?.token !== 'string' || !result.token.trim()) {
        throw new Error('The sign-in endpoint did not return an admin session.');
      }
      sessionStorage.setItem(TOKEN_KEY, result.token);
      setToken(result.token);
      setPassword('');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not sign in.',
      );
    } finally {
      setLoginBusy(false);
    }
  }

  if (token) {
    return <AdminDashboard key={token} token={token} onSignOut={clearSession} />;
  }

  return (
    <main className="admin-login-page">
      <a
        className="admin-back-link"
        href={storefrontUrl('/')}
      >
        <ArrowLeft size={16} />
        Return to FIDA
      </a>

      <section className="admin-login-card">
        <a
          className="admin-mark"
          href={storefrontUrl('/')}
          aria-label="FIDA home"
        >
          FIDA
          <span>STUDIO</span>
        </a>

        <div className="admin-login-icon">
          <ShieldCheck size={23} />
        </div>

        <p className="admin-kicker">PRIVATE WORKSPACE</p>

        <h1>
          Welcome <em>back.</em>
        </h1>

        <p className="admin-login-intro">
          Sign in to manage the FIDA collection, product
          imagery and publication status.
        </p>

        {error && (
          <div className="admin-alert" role="alert">
            <CircleAlert size={17} />
            {error}
          </div>
        )}

        <form
          className="admin-login-form"
          onSubmit={signIn}
        >
          <label>
            Admin username
            <input
              autoComplete="username"
              value={username}
              onChange={event =>
                setUsername(event.target.value)
              }
              required
            />
          </label>

          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={event =>
                setPassword(event.target.value)
              }
              required
            />
          </label>

          <button
            className="admin-primary-button"
            type="submit"
            disabled={loginBusy || Boolean(configurationError)}
          >
            {loginBusy ? 'Signing in…' : 'Sign in securely'}
            <ArrowRight size={17} />
          </button>
        </form>

        <div className="admin-security-note">
          <ShieldCheck size={14} />
          Protected admin session · 8-hour expiry
        </div>
      </section>

      <p className="admin-login-foot">
        FIDA · Fashions &amp; Lifestyles
      </p>
    </main>
  );
}

function AdminDashboard({
  token,
  onSignOut,
}: {
  token: string;
  onSignOut: (token: string, message: string) => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [dbConnected, setDbConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [categorySaving, setCategorySaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [view, setView] = useState<View>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [categoryEditorOpen, setCategoryEditorOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryParent, setCategoryParent] = useState<Category['parent']>('women');
  const [categoryError, setCategoryError] = useState('');
  const [categoryThumbnailFile, setCategoryThumbnailFile] = useState<File | null>(null);
  const [categoryThumbnailPreview, setCategoryThumbnailPreview] = useState('');
  const [removeCategoryThumbnail, setRemoveCategoryThumbnail] = useState(false);
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [brokenPreview, setBrokenPreview] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [categoryNotice, setCategoryNotice] = useState('');
  const [confirmation, setConfirmation] = useState<
    { kind: 'product'; item: Product } | { kind: 'category'; item: Category } | null
  >(null);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview(
        draft.image ? productImageUrl(draft.image) : '',
      );
      return;
    }

    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);

    return () => URL.revokeObjectURL(url);
  }, [imageFile, draft.image]);

  useEffect(() => {
    if (!categoryThumbnailFile) {
      setCategoryThumbnailPreview('');
      return;
    }
    const url = URL.createObjectURL(categoryThumbnailFile);
    setCategoryThumbnailPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [categoryThumbnailFile]);

  useEffect(() => {
    const controller = new AbortController();
    void refreshProducts(controller.signal);
    void refreshCategories(controller.signal);
    return () => controller.abort();
  }, []);

  async function request<T>(
    path: string,
    init: RequestInit = {},
    allowEmpty = false,
  ): Promise<T> {
    const response = await fetch(apiUrl(path), {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
    });

    if (response.status === 401 && !init.signal?.aborted) {
      onSignOut(token, 'Your session expired. Sign in again to continue.');
    }
    return readResponse<T>(response, allowEmpty);
  }

  async function loadProducts(signal?: AbortSignal) {
    try {
      const data = await request<unknown>('/api/products?admin=1', { signal });
      const refreshed = readList(data, readProduct, 'products');
      if (!signal?.aborted) {
        setProducts(refreshed);
        setDbConnected(true);
      }
      return refreshed;
    } catch (reason) {
      if (!signal?.aborted) setDbConnected(false);
      throw reason;
    }
  }

  async function refreshProducts(signal?: AbortSignal) {
    setLoading(true);
    setError('');
    try {
      await loadProducts(signal);
    } catch (reason) {
      if (!signal?.aborted) setError(errorMessage(reason, 'Could not load products.'));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  async function refreshCategories(signal?: AbortSignal) {
    setCategoriesLoading(true);
    setCategoryError('');
    setCategoriesLoaded(false);
    try {
      const response = await fetch(apiUrl('/api/categories'), { cache: 'no-store', signal });
      const data = await readResponse<unknown>(response);
      const refreshed = readList(data, readCategory, 'categories');
      if (!signal?.aborted) {
        setCategories(refreshed);
        setCategoriesLoaded(true);
      }
      return refreshed;
    } catch (reason) {
      if (!signal?.aborted) {
        setCategoryError(errorMessage(reason, 'Could not load categories.'));
      }
    } finally {
      if (!signal?.aborted) setCategoriesLoading(false);
    }
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (categorySaving || categoriesLoading) return;

    const name = categoryName.trim();
    if (!name) {
      setCategoryError('Enter a category name.');
      return;
    }

    setCategorySaving(true);
    setCategoryError('');
    setCategoryNotice('');
    try {
      const path = editingCategory
        ? `/api/categories?id=${encodeURIComponent(editingCategory.id)}`
        : '/api/categories';
      const file = categoryThumbnailFile ? await prepareImage(categoryThumbnailFile) : null;
      const thumbnail = file
        ? { imageData: await fileToBase64(file), imageMimeType: file.type.toLowerCase() }
        : removeCategoryThumbnail ? null : undefined;
      const category = readCategory(await request<unknown>(path, {
        method: editingCategory ? 'PUT' : 'POST',
        body: JSON.stringify({ name, parent: categoryParent, thumbnail }),
      }));
      setCategories(current => [
        ...current.filter(item => item.id !== (editingCategory?.id ?? category.id)),
        category,
      ].sort((a, b) => a.parent.localeCompare(b.parent) || a.name.localeCompare(b.name)));
      if ((file && !category.thumbnail) || (removeCategoryThumbnail && category.thumbnail !== null)) {
        setEditingCategory(category);
        throw new Error('The category was saved, but the backend did not confirm the thumbnail change. Check the backend deployment.');
      }
      setCategoryName('');
      setCategoryParent('women');
      setEditingCategory(null);
      setCategoryThumbnailFile(null);
      setRemoveCategoryThumbnail(false);
      setCategoryNotice(`“${category.name}” ${editingCategory ? 'updated' : 'added'}.`);

      if (editingCategory) {
        try {
          await loadProducts();
        } catch (reason) {
          setError(`The category was updated, but the product list could not refresh. ${errorMessage(reason, '')}`);
        }
      }
    } catch (reason) {
      setCategoryError(errorMessage(reason, 'Could not save the category.'));
    } finally {
      setCategorySaving(false);
    }
  }

  function openCategoryEditor(category?: Category) {
    setEditingCategory(category ?? null);
    setCategoryName(category?.name ?? '');
    setCategoryParent(category?.parent ?? 'women');
    setCategoryThumbnailFile(null);
    setRemoveCategoryThumbnail(false);
    setCategoryNotice('');
    if (categoriesLoaded) setCategoryError('');
    setCategoryEditorOpen(true);
  }

  async function deleteCategory(category: Category) {
    if (categorySaving || category.product_count > 0) return;

    setCategorySaving(true);
    setCategoryError('');
    setCategoryNotice('');
    try {
      await request(
        `/api/categories?id=${encodeURIComponent(category.id)}`,
        { method: 'DELETE' },
        true,
      );

      const refreshed = await refreshCategories();
      if (!refreshed) return;
      if (refreshed.some(item => item.id === category.id)) {
        throw new Error('The category is still listed by the FIDA API. Check the backend deployment.');
      }
      if (editingCategory?.id === category.id) {
        setEditingCategory(null);
        setCategoryName('');
        setCategoryParent('women');
        setCategoryThumbnailFile(null);
        setRemoveCategoryThumbnail(false);
      }
      setCategoryNotice(`“${category.name}” category deleted.`);
    } catch (reason) {
      setCategoryError(errorMessage(reason, 'Could not delete the category.'));
    } finally {
      setCategorySaving(false);
    }
  }

  function openNewProduct() {
    setEditing(null);
    const category = availableCategories.includes('Lehengas')
      ? 'Lehengas'
      : availableCategories[0] ?? '';
    setDraft({ ...emptyDraft(), category });
    setImageFile(null);
    setBrokenPreview('');
    setError('');
    setNotice('');
    setEditorOpen(true);
  }

  function openEditProduct(product: Product) {
    setEditing(product);
    setDraft(toDraft(product));
    setImageFile(null);
    setBrokenPreview('');
    setError('');
    setNotice('');
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    setImageFile(null);
  }

  function updateDraft<K extends keyof ProductDraft>(
    key: K,
    value: ProductDraft[K],
  ) {
    setDraft(current => ({ ...current, [key]: value }));
    setError('');
  }

  function chooseImage(file?: File) {
    if (!file) return;

    try {
      validateImageFile(file);
    } catch (reason) {
      setError(errorMessage(reason, 'Choose a valid product image.'));
      return;
    }

    setError('');
    setBrokenPreview('');
    setImageFile(file);
  }

  async function saveProduct(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (saving || categoriesLoading) return;
    if (!draft.name.trim() || !draft.category.trim()) {
      setError('Enter a product name and category.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const preparedImage = imageFile
        ? await prepareImage(imageFile)
        : null;

      const body = {
        ...draft,
        name: draft.name.trim(),
        image: draft.image.trim(),
        ...(preparedImage
          ? {
              imageData: await fileToBase64(preparedImage),
              imageMimeType:
                preparedImage.type.toLowerCase(),
            }
          : {}),
      };

      const url = editing
        ? `/api/products?id=${encodeURIComponent(editing.id)}`
        : '/api/products';

      const savedProduct = readProduct(await request<unknown>(url, {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      }));

      closeEditor();

      setProducts(current =>
        editing
          ? current.map(product =>
              product.id === savedProduct.id
                ? savedProduct
                : product,
            )
          : [savedProduct, ...current],
      );

      setNotice(editing ? 'Product updated.' : 'Product added.');
      void refreshCategories();

      try {
        await loadProducts();
      } catch (refreshReason) {
        const detail =
          refreshReason instanceof Error
            ? refreshReason.message
            : 'Unknown refresh error.';

        setError(
          `The product was saved, but the catalogue could not refresh: ${detail}`,
        );
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not save the product.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteProduct(product: Product) {
    if (busyId) return;

    setBusyId(product.id);
    setError('');
    setNotice('');

    try {
      const result = await request<{ id: string; deleted: boolean }>(
        `/api/admin/delete-product?id=${encodeURIComponent(product.id)}`,
        { method: 'DELETE' },
      );
      if (result?.id !== product.id || result.deleted !== true) {
        throw new Error('The FIDA API did not confirm permanent deletion.');
      }

      setProducts(current => current.filter(item => item.id !== product.id));
      setNotice(`“${product.name}” was permanently deleted.`);
      void refreshCategories();

      try {
        await loadProducts();
      } catch (reason) {
        setError(`The product was deleted, but the catalogue could not refresh. ${errorMessage(reason, '')}`);
      }
    } catch (reason) {
      setError(errorMessage(reason, 'Could not delete the product.'));
    } finally {
      setBusyId('');
    }
  }

  async function restoreProduct(product: Product) {
    if (busyId) return;
    setBusyId(product.id);
    setError('');
    setNotice('');

    try {
      const restoredProduct = readProduct(await request<unknown>(
        `/api/products?id=${encodeURIComponent(product.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...toDraft(product),
            deleted: false,
            published: false,
          }),
        },
      ));
      if (restoredProduct.deleted || restoredProduct.published) {
        throw new Error('The FIDA API did not return the product as a restored draft.');
      }
      void refreshCategories();

      setProducts(current =>
        current.map(item =>
          item.id === restoredProduct.id
            ? restoredProduct
            : item,
        ),
      );

      setNotice(
        'Product restored as a draft. Publish it when it is ready for customers.',
      );

      try {
        await loadProducts();
      } catch (refreshReason) {
        const detail =
          refreshReason instanceof Error
            ? refreshReason.message
            : 'Unknown refresh error.';

        setError(
          `The product was restored, but the catalogue could not refresh: ${detail}`,
        );
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not restore the product.',
      );
    } finally {
      setBusyId('');
    }
  }

  const activeProducts = products.filter(
    product => product.deleted !== 1,
  );

  const summary = {
    total: activeProducts.length,
    published: activeProducts.filter(
      product => product.published === 1,
    ).length,
    drafts: activeProducts.filter(
      product => product.published !== 1,
    ).length,
    featured: activeProducts.filter(
      product =>
        product.featured === 1 && product.published === 1,
    ).length,
  };

  const filteredProducts = useMemo(
    () =>
      products.filter(product => {
        const matchesView =
          view === 'archived'
            ? product.deleted === 1
            : product.deleted !== 1 &&
              (view === 'all' ||
                (view === 'published'
                  ? product.published === 1
                  : product.published !== 1));

        const haystack =
          `${product.name} ${product.category} ${product.description}`.toLowerCase();

        return (
          matchesView &&
          haystack.includes(search.trim().toLowerCase())
        );
      }),
    [products, search, view],
  );
  const availableCategories = Array.from(new Set(
    categoriesLoaded
      ? categories.map(category => category.name)
      : [...categorySuggestions, ...products.map(product => product.category)],
  ));

  const categoryThumbnail = categoryThumbnailFile
    ? categoryThumbnailPreview
    : !removeCategoryThumbnail && editingCategory?.thumbnail ? apiUrl(editingCategory.thumbnail) : '';

  const productActionsBusy = loading || saving || Boolean(busyId);
  const dismissEditor = () => {
    if (!saving) closeEditor();
  };
  const dismissCategories = () => {
    if (!categorySaving) setCategoryEditorOpen(false);
  };

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <a
          className="admin-mark"
          href={storefrontUrl('/')}
          aria-label="FIDA home"
        >
          FIDA
          <span>STUDIO</span>
        </a>

        <div className="admin-workspace-label">
          MANAGEMENT
        </div>

        <div className="admin-side-link is-active">
          <LayoutDashboard size={17} />
          Product catalogue
        </div>

        <a
          className="admin-side-link"
          href={storefrontUrl('/products')}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={16} />
          View storefront
        </a>

        <div className="admin-sidebar-bottom">
          <div className="admin-session-chip">
            <span
              className={`admin-session-dot ${
                dbConnected ? '' : 'is-offline'
              }`}
            />

            {dbConnected
              ? 'PostgreSQL connected'
              : 'Database connection pending'}
          </div>

          <button
            className="admin-logout"
            onClick={() => {
              onSignOut(token, '');
            }}
          >
            <LogOut size={16} />
            Sign out
          </button>
        </div>
      </aside>

      <section className="admin-main">
        <header className="admin-topbar">
          <div>
            <p className="admin-kicker">
              FIDA / COMMERCE
            </p>

            <p className="admin-breadcrumb">
              Studio <span>/</span> Product catalogue
            </p>
          </div>

          <div className="admin-topbar-actions">
            <span className="admin-secure-tag">
              <ShieldCheck size={15} />
              Secure session
            </span>

            <button
              className="admin-secondary-button"
              onClick={() => openCategoryEditor()}
              disabled={productActionsBusy}
            >
              <Tags size={16} />
              Manage categories
            </button>

            <button
              className="admin-primary-button admin-add-button"
              onClick={openNewProduct}
              disabled={productActionsBusy || categoriesLoading}
            >
              <Plus size={17} />
              Add product
            </button>
          </div>
        </header>

        <div className="admin-content">
          <div className="admin-page-heading">
            <div>
              <p className="admin-kicker">
                THE COLLECTION
              </p>

              <h1>
                Product <em>studio.</em>
              </h1>

              <p>
                Manage what customers discover on the FIDA
                storefront.
              </p>
            </div>
          </div>

          {error && !editorOpen && (
            <div
              className="admin-alert admin-alert-wide"
              role="alert"
            >
              <CircleAlert size={17} />
              {error}

              <button
                onClick={() => setError('')}
                aria-label="Dismiss error"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {notice && (
            <div className="admin-success" role="status">
              <Check size={17} />
              {notice}

              <button
                onClick={() => setNotice('')}
                aria-label="Dismiss message"
              >
                <X size={16} />
              </button>
            </div>
          )}

          <div className="admin-stats-grid">
            <div className="admin-stat">
              <span className="admin-stat-icon">
                <Package size={18} />
              </span>

              <span className="admin-stat-label">
                Active products
              </span>

              <strong>{summary.total}</strong>
              <small>Across all categories</small>
            </div>

            <div className="admin-stat">
              <span className="admin-stat-icon">
                <Eye size={18} />
              </span>

              <span className="admin-stat-label">
                Published
              </span>

              <strong>{summary.published}</strong>
              <small>Visible to customers</small>
            </div>

            <div className="admin-stat">
              <span className="admin-stat-icon">
                <Clock3 size={18} />
              </span>

              <span className="admin-stat-label">
                Drafts
              </span>

              <strong>{summary.drafts}</strong>
              <small>Not on the storefront</small>
            </div>

            <div className="admin-stat">
              <span className="admin-stat-icon">
                <Check size={18} />
              </span>

              <span className="admin-stat-label">
                Featured pieces
              </span>

              <strong>{summary.featured}</strong>
              <small>Highlighted on home</small>
            </div>
          </div>

          <section className="admin-catalog-panel">
            <div className="admin-catalog-head">
              <div>
                <h2>Your catalogue</h2>

                <p>
                  Changes saved here are shared with the
                  public website through PostgreSQL.
                </p>
              </div>

              <span
                className={`admin-live-indicator ${
                  dbConnected ? '' : 'is-offline'
                }`}
              >
                <span />

                {dbConnected
                  ? 'LIVE SYNC'
                  : loading
                    ? 'SYNCING'
                    : 'SYNC UNAVAILABLE'}
              </span>
            </div>

            <div className="admin-catalog-toolbar">
              <div
                className="admin-view-tabs"
                role="tablist"
                aria-label="Filter products"
              >
                {(
                  [
                    ['all', 'All products'],
                    ['published', 'Published'],
                    ['drafts', 'Drafts'],
                    ['archived', 'Archived'],
                  ] as [View, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={view === key}
                    className={
                      view === key ? 'is-selected' : ''
                    }
                    onClick={() => setView(key)}
                  >
                    {label}

                    {key === 'archived' &&
                    products.some(
                      product => product.deleted === 1,
                    ) ? (
                      <span className="admin-tab-count">
                        {
                          products.filter(
                            product =>
                              product.deleted === 1,
                          ).length
                        }
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>

              <label className="admin-search">
                <Search size={16} />

                <input
                  value={search}
                  onChange={event =>
                    setSearch(event.target.value)
                  }
                  placeholder="Search the catalogue"
                  aria-label="Search products"
                />

                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </label>
            </div>

            {loading ? (
              <div className="admin-table-empty">
                <div className="admin-loader" />
                <p>Loading your catalogue…</p>
              </div>
            ) : !dbConnected && !products.length ? (
              <div className="admin-table-empty">
                <p>Could not load the catalogue.</p>
                <button className="admin-secondary-button" onClick={() => void refreshProducts()}>
                  Retry catalogue
                </button>
              </div>
            ) : filteredProducts.length ? (
              <div className="admin-table-scroll">
                <table className="admin-product-table">
                  <thead>
                    <tr>
                      <th>PRODUCT</th>
                      <th>CATEGORY</th>
                      <th>PRICE / LABEL</th>
                      <th>STATUS</th>
                      <th>FEATURED</th>

                      <th>
                        <span className="sr-only">
                          Actions
                        </span>
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredProducts.map(product => (
                      <tr key={product.id}>
                        <td>
                          <div className="admin-product-cell">
                            <img
                              key={product.image}
                              src={productImageUrl(
                                product.image,
                              )}
                              alt=""
                              loading="lazy"
                              onError={event => {
                                event.currentTarget.style.visibility =
                                  'hidden';
                              }}
                            />

                            <div>
                              <strong>
                                {product.name}
                              </strong>

                              <small>{product.id}</small>
                            </div>
                          </div>
                        </td>

                        <td>
                          <span className="admin-category-chip">
                            {product.category}
                          </span>
                        </td>

                        <td>
                          {product.price || (
                            <span className="admin-muted">
                              On enquiry
                            </span>
                          )}
                        </td>

                        <td>
                          <span
                            className={`admin-status ${
                              product.deleted === 1
                                ? 'status-archived'
                                : product.published === 1
                                  ? 'status-published'
                                  : 'status-draft'
                            }`}
                          >
                            <span />

                            {product.deleted === 1
                              ? 'Archived'
                              : product.published === 1
                                ? 'Published'
                                : 'Draft'}
                          </span>
                        </td>

                        <td>
                          {product.featured === 1 &&
                          product.published === 1 ? (
                            <span className="admin-featured">
                              <Check size={13} />
                              Featured
                            </span>
                          ) : (
                            <span className="admin-muted">
                              —
                            </span>
                          )}
                        </td>

                        <td>
                          <div className="admin-row-actions">
                            {product.deleted === 1 ? (
                              <button
                                title="Restore as draft"
                                aria-label={`Restore ${product.name}`}
                                disabled={productActionsBusy}
                                onClick={() =>
                                  void restoreProduct(
                                    product,
                                  )
                                }
                              >
                                <ArrowDownToLine
                                  size={16}
                                />
                              </button>
                            ) : (
                              <button
                                title="Edit product"
                                aria-label={`Edit ${product.name}`}
                                disabled={productActionsBusy || categoriesLoading}
                                onClick={() =>
                                  openEditProduct(product)
                                }
                              >
                                <Edit3 size={16} />
                              </button>
                            )}

                            <button
                              className="is-danger"
                              title="Delete product permanently"
                              aria-label={`Delete ${product.name}`}
                              disabled={productActionsBusy}
                              onClick={() => setConfirmation({ kind: 'product', item: product })}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="admin-table-empty">
                <div className="admin-empty-icon">
                  <Package size={22} />
                </div>

                <h3>
                  {search
                    ? 'No matching products'
                    : view === 'archived'
                      ? 'No archived products'
                      : 'Nothing in this view yet'}
                </h3>

                <p>
                  {search
                    ? 'Try a different product name or category.'
                    : 'Add a product to start building your collection.'}
                </p>

                {view !== 'archived' && (
                  <button
                    className="admin-secondary-button"
                    onClick={openNewProduct}
                    disabled={productActionsBusy || categoriesLoading}
                  >
                    <Plus size={16} />
                    Add your first product
                  </button>
                )}
              </div>
            )}

            <div className="admin-table-footer">
              <span>
                {filteredProducts.length}{' '}
                {filteredProducts.length === 1
                  ? 'product'
                  : 'products'}{' '}
                shown
              </span>

              <span>
                <ShieldCheck size={14} />
                Product details stored in PostgreSQL
              </span>
            </div>
          </section>

          <footer className="admin-footer">
            <span>FIDA STUDIO · PRODUCT MANAGEMENT</span>

            <span>
              Saved products sync to{' '}
              <a href={storefrontUrl('/products')}>
                the public collection
                <ExternalLink size={11} />
              </a>
            </span>
          </footer>
        </div>
      </section>

      {editorOpen && (
        <AdminDialog titleId="admin-editor-title" onDismiss={dismissEditor}>
          <section className="admin-editor-modal">
            <header className="admin-editor-header">
              <div>
                <p className="admin-kicker">
                  COLLECTION MANAGEMENT
                </p>

                <h2 id="admin-editor-title">
                  {editing ? 'Edit product' : 'Add a product'}
                </h2>

                <p>
                  {editing
                    ? 'Refine the details and publish status.'
                    : 'Introduce a new piece to the FIDA collection.'}
                </p>
              </div>

              <button
                className="admin-icon-button"
                type="button"
                onClick={dismissEditor}
                disabled={saving}
                aria-label="Close editor"
              >
                <X size={20} />
              </button>
            </header>

            <form
              className="admin-editor-form"
              onSubmit={saveProduct}
            >
              <div className="admin-editor-layout" inert={saving}>
                <div className="admin-editor-fields">
                  <div className="admin-form-grid">
                    <label className="admin-form-field admin-field-full">
                      Product name

                      <input
                        value={draft.name}
                        maxLength={160}
                        onChange={event =>
                          updateDraft(
                            'name',
                            event.target.value,
                          )
                        }
                        placeholder="e.g. Ivory Embroidered Lehenga"
                        required
                      />
                    </label>

                    <label className="admin-form-field">
                      Category

                      <select
                        value={draft.category}
                        onChange={event =>
                          updateDraft(
                            'category',
                            event.target.value,
                          )
                        }
                        required
                        disabled={saving}
                      >
                        <option value="" disabled>
                          Select a category
                        </option>

                        {draft.category &&
                          !availableCategories.includes(
                            draft.category,
                          ) && (
                            <option
                              value={draft.category}
                            >
                              {draft.category}
                            </option>
                          )}

                        {availableCategories.map(
                          category => (
                            <option
                              key={category}
                              value={category}
                            >
                              {category}
                            </option>
                          ),
                        )}
                      </select>

                      {categoriesLoaded && !availableCategories.length && !draft.category && (
                        <small>Add a category in Manage categories before creating a product.</small>
                      )}
                    </label>

                    <label className="admin-form-field">
                      Price / display label

                      <input
                        value={draft.price}
                        maxLength={100}
                        onChange={event =>
                          updateDraft(
                            'price',
                            event.target.value,
                          )
                        }
                        placeholder="e.g. ₹12,500 or On enquiry"
                      />

                      <small>
                        Leave blank to show “Details &amp;
                        availability on enquiry”.
                      </small>
                    </label>

                    <label className="admin-form-field admin-field-full">
                      Product description

                      <textarea
                        value={draft.description}
                        maxLength={8000}
                        onChange={event =>
                          updateDraft(
                            'description',
                            event.target.value,
                          )
                        }
                        rows={4}
                        placeholder="Describe the silhouette, fabric, craft and details…"
                      />
                    </label>

                    <label className="admin-form-field admin-field-full">
                      Image URL

                      <input
                        value={draft.image}
                        onChange={event => {
                          updateDraft(
                            'image',
                            event.target.value,
                          );
                          setImageFile(null);
                        }}
                        placeholder="https://… or /assets/products/…"
                      />

                      <small>
                        Use an HTTPS image URL, or upload a
                        file below. Local uploads are stored
                        in PostgreSQL.
                      </small>
                    </label>
                  </div>

                  <div className="admin-publish-options">
                    <label className="admin-toggle">
                      <input
                        type="checkbox"
                        checked={draft.published}
                        onChange={event =>
                          updateDraft(
                            'published',
                            event.target.checked,
                          )
                        }
                      />

                      <span className="admin-toggle-track" />

                      <span>
                        <strong>
                          Publish to storefront
                        </strong>

                        <small>
                          Customers can see this product on
                          /products.
                        </small>
                      </span>
                    </label>

                    <label className="admin-toggle">
                      <input
                        type="checkbox"
                        checked={draft.featured}
                        onChange={event =>
                          updateDraft(
                            'featured',
                            event.target.checked,
                          )
                        }
                      />

                      <span className="admin-toggle-track" />

                      <span>
                        <strong>
                          Feature on homepage
                        </strong>

                        <small>
                          Show this piece in the featured
                          collection.
                        </small>
                      </span>
                    </label>
                  </div>
                </div>

                <aside className="admin-image-panel">
                  <p className="admin-kicker">
                    PRODUCT IMAGE
                  </p>

                  <div
                    className={`admin-image-preview ${
                      imagePreview && brokenPreview !== imagePreview ? 'has-image' : ''
                    }`}
                  >
                    {imagePreview && brokenPreview !== imagePreview ? (
                      <img
                        key={imagePreview}
                        src={imagePreview}
                        alt="Product preview"
                        onError={() => setBrokenPreview(imagePreview)}
                      />
                    ) : (
                      <div>
                        <ImagePlus size={30} />
                        <span>{imagePreview ? 'Image preview unavailable' : 'Image preview'}</span>
                      </div>
                    )}
                  </div>

                  <label className="admin-upload-button">
                    <Upload size={16} />

                    {imageFile
                      ? 'Choose another image'
                      : 'Upload image'}

                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                      onChange={event => {
                        chooseImage(event.currentTarget.files?.[0]);
                        event.currentTarget.value = '';
                      }}
                    />
                  </label>

                  {imageFile && (
                    <p className="admin-upload-file">
                      <Check size={13} />
                      {imageFile.name}
                    </p>
                  )}

                  <p className="admin-upload-tip">
                    JPG, PNG or WebP · Up to 10 MB; large
                    photos are optimized to fit. GIF and
                    AVIF · Up to 2 MB. Uploaded photos are
                    stored in PostgreSQL.
                  </p>
                </aside>
              </div>

              {error && (
                <div className="admin-alert" role="alert">
                  <CircleAlert size={16} />
                  {error}
                </div>
              )}

              <footer className="admin-editor-footer">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={dismissEditor}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  className="admin-primary-button"
                  type="submit"
                  disabled={saving || categoriesLoading}
                >
                  {saving
                    ? 'Saving product…'
                    : editing
                      ? 'Save changes'
                      : 'Add product'}

                  {!saving && <ArrowRight size={16} />}
                </button>
              </footer>
            </form>
          </section>
        </AdminDialog>
      )}

      {categoryEditorOpen && (
        <AdminDialog titleId="admin-category-title" onDismiss={dismissCategories}>
          <section className="admin-editor-modal">
            <header className="admin-editor-header">
              <div>
                <p className="admin-kicker">
                  COLLECTION MANAGEMENT
                </p>
                <h2 id="admin-category-title">
                  {editingCategory ? 'Edit category' : 'Manage categories'}
                </h2>
                <p>
                  New categories appear on the storefront immediately,
                  even before products are added.
                </p>
              </div>
              <button
                className="admin-icon-button"
                type="button"
                onClick={dismissCategories}
                aria-label="Close categories"
                disabled={categorySaving}
              >
                <X size={20} />
              </button>
            </header>

            <form
              className="admin-editor-form"
              onSubmit={saveCategory}
            >
              <div className="admin-form-grid admin-category-fields" inert={categorySaving}>
                <label className="admin-form-field admin-field-full">
                  Category name
                  <input
                    value={categoryName}
                    maxLength={100}
                    onChange={event =>
                      setCategoryName(event.target.value)
                    }
                    placeholder="e.g. Handbags"
                    required
                  />
                </label>
                <label className="admin-form-field admin-field-full">
                  Main category
                  <select
                    value={categoryParent}
                    onChange={event =>
                      setCategoryParent(
                        event.target.value as Category['parent'],
                      )
                    }
                  >
                    <option value="women">Women’s Wear</option>
                    <option value="accessories">Accessories</option>
                  </select>
                </label>
                <div className="admin-field-full admin-category-thumbnail-field">
                  {categoryThumbnail ? (
                    <img className="admin-category-thumbnail-preview" src={categoryThumbnail} alt="Category thumbnail preview" />
                  ) : (
                    <div className="admin-category-thumbnail-preview" aria-hidden="true"><ImagePlus size={24} /></div>
                  )}
                  <div>
                    <label className="admin-upload-button">
                      <Upload size={16} />
                      {categoryThumbnail ? 'Replace thumbnail' : 'Upload thumbnail'}
                      <input
                        type="file"
                        aria-label="Category thumbnail"
                        accept={SUPPORTED_IMAGE_TYPES.join(',')}
                        onChange={event => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = '';
                          if (!file) return;
                          try {
                            validateImageFile(file);
                            setCategoryError('');
                            setCategoryThumbnailFile(file);
                            setRemoveCategoryThumbnail(false);
                          } catch (reason) {
                            setCategoryError(errorMessage(reason, 'Choose a valid category thumbnail.'));
                          }
                        }}
                      />
                    </label>
                    {categoryThumbnailFile && <p className="admin-upload-file">{categoryThumbnailFile.name}</p>}
                    {(categoryThumbnailFile || editingCategory?.thumbnail) && (
                      <button
                        className="admin-secondary-button admin-thumbnail-reset"
                        type="button"
                        onClick={() => {
                          if (categoryThumbnailFile) setCategoryThumbnailFile(null);
                          else setRemoveCategoryThumbnail(!removeCategoryThumbnail);
                          setCategoryError('');
                        }}
                      >
                        {categoryThumbnailFile ? 'Discard selected image' : removeCategoryThumbnail ? 'Keep current thumbnail' : 'Remove thumbnail'}
                      </button>
                    )}
                    {removeCategoryThumbnail && <p className="admin-upload-tip">The thumbnail will be removed when you save.</p>}
                  </div>
                </div>
              </div>

              {categoryError && (
                <div className="admin-alert" role="alert">
                  <CircleAlert size={16} />
                  {categoryError}
                </div>
              )}

              {categoryNotice && <div className="admin-success" role="status">{categoryNotice}</div>}
              {categoriesLoading && <p role="status">Loading categories…</p>}
              {!categoriesLoading && !categoriesLoaded && (
                <button
                  className="admin-secondary-button"
                  type="button"
                  onClick={() => void refreshCategories()}
                >
                  Retry categories
                </button>
              )}

              <div className="admin-table-scroll">
                <table className="admin-product-table">
                  <thead>
                    <tr>
                      <th>CATEGORY</th>
                      <th>MAIN CATEGORY</th>
                      <th>PRODUCTS</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map(category => (
                      <tr key={category.id}>
                        <td>
                          <div className="admin-category-name">
                            {category.thumbnail && (
                              <img className="admin-category-thumbnail" src={apiUrl(category.thumbnail)} alt="" loading="lazy" />
                            )}
                            {category.name}
                          </div>
                        </td>
                        <td>
                          {category.parent === 'women'
                            ? 'Women’s Wear'
                            : 'Accessories'}
                        </td>
                        <td>{category.product_count}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              title={`Edit ${category.name}`}
                              aria-label={`Edit ${category.name}`}
                              disabled={categorySaving || categoriesLoading || !categoriesLoaded}
                              onClick={() => openCategoryEditor(category)}
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              type="button"
                              className="is-danger"
                              title={
                                category.product_count
                                  ? 'Move products before deleting'
                                  : `Delete ${category.name}`
                              }
                              aria-label={`Delete ${category.name}`}
                              disabled={categorySaving || categoriesLoading || !categoriesLoaded || category.product_count > 0}
                              onClick={() => setConfirmation({ kind: 'category', item: category })}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <footer className="admin-editor-footer">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={dismissCategories}
                  disabled={categorySaving}
                >
                  Done
                </button>
                <button
                  className="admin-primary-button"
                  type="submit"
                  disabled={categorySaving || categoriesLoading || !categoriesLoaded}
                >
                  {categorySaving
                    ? 'Saving…'
                    : editingCategory
                      ? 'Update category'
                      : 'Add category'}
                  {!categorySaving && <ArrowRight size={16} />}
                </button>
              </footer>
            </form>
          </section>
        </AdminDialog>
      )}
      {confirmation && (
        <AdminDialog
          titleId="admin-confirm-title"
          onDismiss={() => setConfirmation(null)}
          compact
        >
          <section className="admin-editor-modal admin-confirm-modal">
            <header className="admin-editor-header">
              <div>
                <h2 id="admin-confirm-title">
                  {confirmation.kind === 'product' ? 'Delete product permanently?' : 'Delete category?'}
                </h2>
                <p>
                  {confirmation.kind === 'product'
                    ? `“${confirmation.item.name}” will be permanently deleted from the database. This cannot be undone.`
                    : `“${confirmation.item.name}” will be removed from the category list and the storefront.`}
                </p>
              </div>
            </header>
            <footer className="admin-editor-footer">
              <button
                type="button"
                className="admin-secondary-button"
                onClick={() => setConfirmation(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-primary-button"
                onClick={() => {
                  setConfirmation(null);
                  if (confirmation.kind === 'product') void deleteProduct(confirmation.item);
                  else void deleteCategory(confirmation.item);
                }}
              >
                {confirmation.kind === 'product' ? 'Delete permanently' : 'Delete category'}
              </button>
            </footer>
          </section>
        </AdminDialog>
      )}
    </main>
  );
}