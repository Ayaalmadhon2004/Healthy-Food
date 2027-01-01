// "Are you sure?" before something that cannot be undone, in the same dialog as deleting a kitchen.
export async function confirmAction({ title, confirm, cancel }: { title: string; confirm: string; cancel: string }): Promise<boolean> {
  // Loaded on demand: most visits never open it.
  const { default: Swal } = await import("sweetalert2");
  const result = await Swal.fire({
    title,
    icon: "warning",
    showCancelButton: true,
    confirmButtonColor: "#b91c1c",
    cancelButtonColor: "#4b5563",
    confirmButtonText: confirm,
    cancelButtonText: cancel,
    customClass: { popup: "rounded-3xl" },
  });
  return result.isConfirmed;
}
