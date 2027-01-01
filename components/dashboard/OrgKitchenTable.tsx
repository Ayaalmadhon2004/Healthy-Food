"use client";

import { useState } from "react";
import { formatCapacity } from "@/lib/capacity";
import { Edit3, Trash2, ChevronLeft, ChevronRight, MapPin, Clock, Users, Search } from "lucide-react";
import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import { deleteKitchenAction } from "@/app/actions/kitchenActions";
import { pickText, toLang, type KitchenView } from "@/lib/types";

interface OrgKitchenTableProps {
  kitchens: KitchenView[];
  lang?: string;
  currentPage?: number;
  // Fetches the list again after a kitchen was deleted.
  onChanged: () => void | Promise<void>;
}

const PAGE_SIZE = 10;

export default function OrgKitchenTable({ kitchens, lang = "en", currentPage = 1, onChanged }: OrgKitchenTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState<number | null>(null);

  const t: Record<string, Record<string, string>> = {
    ar: {
      searchPlaceholder: "ابحث عن مطبخ أو منطقة...",
      name: "المطبخ",
      location: "الموقع",
      time: "وقت التوزيع",
      capacity: "السعة",
      actions: "الإجراءات",
      next: "التالي",
      prev: "السابق",
      page: "صفحة",
      of: "من",
      noResults: "لا توجد مطابخ مضافة حالياً أو لا يوجد نتائج تطابق بحثك",
      confirmTitle: "هل أنت متأكد؟",
      confirmText: "لا يمكن التراجع عن الحذف. ستُلغى أيضاً كل حجوزات الوجبات في هذا المطبخ دون إشعار أصحابها.",
      reservedTomorrow: "وجبات محجوزة لغد",
      deleteFailed: "تعذّر حذف المطبخ",
      deleteFailedHint: "لم يتغيّر شيء. تحقّق من الاتصال وحاول مرة أخرى.",
      edit: "تعديل",
      delete: "حذف",
      deleteBtn: "نعم، احذف",
      cancelBtn: "إلغاء",
      successDelete: "تم الحذف بنجاح"
    },
    en: {
      searchPlaceholder: "Search kitchen or region...",
      name: "Kitchen",
      location: "Location",
      time: "Dist. Time",
      capacity: "Capacity",
      actions: "Actions",
      next: "Next",
      prev: "Previous",
      page: "Page",
      of: "of",
      noResults: "No kitchens found or no results match your search",
      confirmTitle: "Are you sure?",
      confirmText: "This cannot be undone. All meal reservations at this kitchen are cancelled too, and the people are not told.",
      reservedTomorrow: "Reserved for tomorrow",
      deleteFailed: "Could not delete the kitchen",
      deleteFailedHint: "Nothing changed. Check your connection and try again.",
      edit: "Edit",
      delete: "Delete",
      deleteBtn: "Yes, delete",
      cancelBtn: "Cancel",
      successDelete: "Deleted successfully"
    }
  };

  // إصلاح 2: التأكد من اختيار اللغة بشكل صارم
  const currentT = t[lang] || t["en"];

  const getText = (field: KitchenView["name"], language: string) => pickText(field, toLang(language));

  const filtered = kitchens.filter((kitchen) => {
    const name = getText(kitchen.name, lang).toLowerCase();
    const region = getText(kitchen.region, lang).toLowerCase();
    const searchTerm = search.trim().toLowerCase();
    return name.includes(searchTerm) || region.includes(searchTerm);
  });

  // The search covers every kitchen; the result is then cut into pages.
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(currentPage) || 1), totalPages);
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const goToPage = (pageNumber: number) => {
    router.push(`?page=${pageNumber}`);
  };

  const handleSearch = (value: string) => {
    setSearch(value);
    if (currentPage > 1) router.replace("?page=1");
  };

  const handleDelete = async (kitchen: KitchenView) => {
    // Loaded on demand: the dialog library is only needed when someone deletes a kitchen.
    const { default: Swal } = await import("sweetalert2");
    const name = getText(kitchen.name, lang);
    const result = await Swal.fire({
      title: `${currentT.confirmTitle} ${name}`,
      text: `${currentT.confirmText} ${currentT.reservedTomorrow}: ${kitchen.reservedTomorrow ?? 0}`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#b91c1c",
      cancelButtonColor: "#4b5563",
      confirmButtonText: currentT.deleteBtn,
      cancelButtonText: currentT.cancelBtn,
      customClass: { popup: 'rounded-3xl' }
    });
    if (!result.isConfirmed) return;

    setDeleting(kitchen.id);
    let failure: string | null = null;
    try {
      const response = await deleteKitchenAction(kitchen.id);
      if (!response.success) failure = response.error || currentT.deleteFailedHint;
    } catch {
      failure = currentT.deleteFailedHint;
    }

    if (failure === null) {
      Swal.fire({ title: currentT.successDelete, icon: "success", timer: 1500, showConfirmButton: false });
    } else {
      Swal.fire({ title: currentT.deleteFailed, text: failure, icon: "error" });
    }
    // Also after a failure: someone else may have deleted it already.
    await onChanged();
    setDeleting(null);
  };

  return (
    <div className="flex flex-col w-full bg-white rounded-3xl overflow-hidden shadow-sm border border-gray-100 font-sans" dir={lang === "ar" ? "rtl" : "ltr"}>
      
      {/* شريط البحث */}
      <div className="p-5 border-b border-gray-50 flex items-center gap-4 bg-gray-50/30">
        <Search className="text-ink-mute" size={20} />
        <input 
          type="text" 
          placeholder={currentT.searchPlaceholder}
          aria-label={currentT.searchPlaceholder}
          className="bg-transparent border-none outline-none w-full font-medium text-gray-700 placeholder:text-ink-mute"
          value={search}
          onChange={(e) => handleSearch(e.target.value)}
        />
      </div>

      {/* الجدول: صفوف على الشاشات العريضة، وبطاقة لكل مطبخ على الهاتف */}
      <div className="md:overflow-x-auto">
        <table role="table" className="block md:table w-full text-sm">
          <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group bg-gray-50/50 text-ink-mute font-bold border-b border-gray-100">
            <tr role="row" className="text-xs uppercase tracking-wider">
              {[currentT.name, currentT.location, currentT.time, currentT.capacity, currentT.reservedTomorrow].map((heading) => (
                <th key={heading} role="columnheader" scope="col" className="px-4 py-4 text-start">{heading}</th>
              ))}
              <th role="columnheader" scope="col" className="px-4 py-4 text-center">{currentT.actions}</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block md:table-row-group divide-y divide-gray-100">
            {visible.length > 0 ? (
              visible.map((kitchen) => {
                const name = getText(kitchen.name, lang);
                const cells = [
                  { label: currentT.location, value: getText(kitchen.region, lang), icon: <MapPin size={14} className="text-olive-700 shrink-0" aria-hidden="true" /> },
                  { label: currentT.time, value: getText(kitchen.distributionTime, lang), icon: <Clock size={14} className="shrink-0" aria-hidden="true" /> },
                  { label: currentT.capacity, value: formatCapacity(kitchen.capacity, lang), icon: <Users size={14} className="shrink-0" aria-hidden="true" /> },
                  { label: currentT.reservedTomorrow, value: kitchen.reservedTomorrow ?? 0, icon: null },
                ];
                return (
                  <tr key={kitchen.id} role="row" className="block md:table-row p-4 md:p-0 hover:bg-green-50/30 transition-colors">
                    <th role="rowheader" scope="row" className="block md:table-cell md:px-4 md:py-4 text-start text-base md:text-sm font-bold text-gray-800 break-words">
                      {name}
                    </th>
                    {cells.map((cell) => (
                      <td key={cell.label} role="cell" className="flex justify-between gap-3 py-1 md:table-cell md:px-4 md:py-4 text-ink-mute">
                        <span className="md:hidden text-xs font-bold" aria-hidden="true">{cell.label}</span>
                        <span className="inline-flex items-center gap-1 text-end md:text-start">{cell.icon}{cell.value}</span>
                      </td>
                    ))}
                    <td role="cell" className="block md:table-cell pt-2 md:px-4 md:py-4">
                      <div className="flex md:justify-center items-center gap-2">
                        <Link
                          href={`/dashboard/organization/${kitchen.id}/edit`}
                          aria-label={`${currentT.edit} ${name}`}
                          title={`${currentT.edit} ${name}`}
                          className="min-w-11 min-h-11 inline-flex items-center justify-center bg-white border border-gray-200 text-ink-mute rounded-xl hover:border-green-500 hover:text-olive-700 hover:shadow-sm transition-all"
                        >
                          <Edit3 size={18} aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDelete(kitchen)}
                          disabled={deleting !== null}
                          aria-label={`${currentT.delete} ${name}`}
                          title={`${currentT.delete} ${name}`}
                          className="min-w-11 min-h-11 inline-flex items-center justify-center bg-white border border-gray-200 text-ink-mute rounded-xl hover:border-red-500 hover:text-brick-600 hover:shadow-sm transition-all disabled:opacity-50"
                        >
                          <Trash2 size={18} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr role="row" className="block md:table-row">
                <td role="cell" colSpan={6} className="block md:table-cell px-6 py-12 text-center text-ink-mute font-medium italic">
                  {currentT.noResults}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-6 py-5 bg-gray-50/50 border-t border-gray-100">
          <button
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            className="flex items-center gap-2 px-5 py-2.5 bg-white border border-gray-200 rounded-lg disabled:opacity-30 hover:border-green-500 hover:text-olive-700 transition-all text-sm font-bold shadow-sm"
          >
            {lang === "ar" ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
            {currentT.prev}
          </button>

          <div className="px-4 py-2 bg-white rounded-full border border-gray-100 shadow-sm text-xs font-black text-ink-mute">
            {currentT.page} <span className="text-olive-700 mx-1">{page}</span> {currentT.of} {totalPages}
          </div>

          <button
            onClick={() => goToPage(page + 1)}
            disabled={page >= totalPages}
            className="flex items-center gap-2 px-5 py-2.5 bg-white border border-gray-200 rounded-lg disabled:opacity-30 hover:border-green-500 hover:text-olive-700 transition-all text-sm font-bold shadow-sm"
          >
            {currentT.next}
            {lang === "ar" ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
          </button>
        </div>
      )}
    </div>
  );
}