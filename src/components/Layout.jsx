export default function Layout({ children }) {
  return (
    <div className="min-h-screen bg-zinc-950 flex justify-center">
      <div className="w-full max-w-[480px] min-h-screen flex flex-col px-5 py-8">
        {children}
      </div>
    </div>
  );
}
