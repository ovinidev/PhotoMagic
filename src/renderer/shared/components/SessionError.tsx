export function SessionError({ retry, tv = false }: { retry: () => void; tv?: boolean }) {
  return (
    <div className={tv ? 'flex h-full flex-col items-center justify-center gap-8 bg-black text-4xl text-white' : 'flex flex-col items-center justify-center gap-4'}>
      <p role="alert">Não foi possível carregar a sessão.</p>
      <button type="button" className="min-h-16 cursor-pointer rounded-xl border px-6" onClick={retry}>
        Tentar novamente
      </button>
    </div>
  )
}
