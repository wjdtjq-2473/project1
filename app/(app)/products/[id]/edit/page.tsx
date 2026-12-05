import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { updateProductAction } from "@/app/(app)/products/actions";
import { ProductForm } from "@/components/products/product-form";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getProduct } from "@/lib/data/products";
import { productIdSchema } from "@/lib/products/validation";

export const metadata: Metadata = { title: "상품 수정" };

export default async function EditProductPage(props: PageProps<"/products/[id]/edit">) {
  const { id } = await props.params;
  const user = await requireUser(`/products/${id}/edit`);
  if (!productIdSchema.safeParse(id).success) notFound();
  const product = await getProduct(user.id, id);
  if (!product) notFound();

  return (
    <div className="max-w-3xl">
      <PageHeader title="상품 수정" description={product.name} />
      <Card>
        <ProductForm action={updateProductAction.bind(null, product.id)} product={product} cancelHref={`/products/${product.id}`} />
      </Card>
    </div>
  );
}
