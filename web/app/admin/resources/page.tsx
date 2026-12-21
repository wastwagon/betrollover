'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AdminSidebar } from '@/components/AdminSidebar';
import { AdminHubTabs } from '@/components/admin/AdminHubTabs';

import { getApiUrl } from '@/lib/site-config';
import { buttonClassName } from '@/components/ui/Button';

interface ResourceCategory {
  id: number;
  slug: string;
  name: string;
  level: string;
  language?: string;
  items: { id: number; slug: string; title: string; type: string; publishedAt: string | null }[];
}

export default function AdminResourcesPage() {
  const router = useRouter();
  const [categories, setCategories] = useState<ResourceCategory[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }
    fetch(`${getApiUrl()}/admin/resources/categories`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setCategories(Array.isArray(data) ? data : []))
      .catch(() => setCategories([]))
      .finally(() => setLoading(false));
  }, [router]);

  return (
    <div className="flex min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <AdminSidebar />
      <main className="admin-main-sibling section-ux-admin-main min-w-0">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:justify-between sm:items-start">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white mb-2">Resource Center</h1>
            <AdminHubTabs hub="content" className="mb-3" />
            <p className="text-gray-600 dark:text-gray-400">Manage articles, strategies, and tools.</p>
          </div>
          <Link
            href="/admin/resources/categories/create"
            className={buttonClassName({ className: 'w-full sm:w-auto' })}
          >
            + Create Category
          </Link>
        </div>

        {loading ? (
          <div className="py-12 text-center text-gray-600">Loading...</div>
        ) : (
          <div className="space-y-6">
            {categories.map((cat) => (
              <div key={cat.id} className="rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center mb-4">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {cat.name} ({cat.slug})
                    {cat.language && cat.language !== 'en' && (
                      <span className="ml-2 text-xs font-normal text-gray-500">[{cat.language}]</span>
                    )}
                  </h2>
                  <span className="flex items-center gap-3">
                    <Link
                      href={`/admin/resources/categories/${cat.id}/edit`}
                      className="text-sm text-[var(--primary)] hover:underline"
                    >
                      Edit
                    </Link>
                    <Link
                      href={`/admin/resources/items/create?categoryId=${cat.id}`}
                      className="text-sm text-[var(--primary)] hover:underline"
                    >
                      + Add Item
                    </Link>
                  </span>
                </div>
                {cat.items?.length === 0 ? (
                  <p className="text-gray-500 text-sm">No items yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {cat.items?.map((item) => (
                      <li key={item.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between py-2 border-b border-gray-100 dark:border-gray-700 last:border-0">
                        <span className="text-gray-900 dark:text-white min-w-0">{item.title}</span>
                        <span className="flex flex-wrap items-center gap-2 shrink-0">
                          <span className="text-xs text-gray-500">
                            {item.type} · {item.publishedAt ? 'Published' : 'Draft'}
                          </span>
                          <Link
                            href={`/admin/resources/items/${item.id}/edit`}
                            className="text-xs text-[var(--primary)] hover:underline"
                          >
                            Edit
                          </Link>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
