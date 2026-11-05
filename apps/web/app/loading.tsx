import Image from "next/image";

export default function Loading() {
  return (
    <div className="flex h-screen items-center justify-center bg-[#002888]/4">
      <div className="relative flex flex-col items-center gap-4">
        <div className="relative">
          <div className="absolute inset-0 animate-ping rounded-2xl bg-[#0078f0]/20" />
          <div className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-[#0078f0]/20">
            <Image
              src="/sky-logo.png"
              alt="SkyProperty"
              width={56}
              height={56}
              className="h-12 w-12 object-contain"
              priority
            />
          </div>
        </div>
        <p className="text-xs font-medium tracking-wide text-[#002888]/70">
          Loading…
        </p>
      </div>
    </div>
  );
}
