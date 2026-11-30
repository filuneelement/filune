import { useEffect, useState } from 'react'

type Result = { status: string; reading?: { locale: string; greeting: string;
  chapters: { id: number; subtitle: string; paragraphs: string[] }[] } }
const endpoint = `/api${window.location.pathname}`
const messages = {
  ko: { title: '루네의 종합 풀이', start: '풀이 생성', retry: '다시 시도', failed: '풀이를 준비하는 중 오류가 났어요.',
    pending: '결제한 풀이를 생성할 수 있어요.', generating: '루네가 풀이를 준비하고 있어요.', unavailable: '지금은 풀이를 열 수 없어요.' },
  ja: { title: 'ルネの総合鑑定', start: '鑑定を作成', retry: '再試行', failed: '鑑定の作成中にエラーが発生しました。',
    pending: 'ご購入の鑑定を作成できます。', generating: 'ルネが鑑定を作成中です。', unavailable: '現在、鑑定を表示できません。' },
  en: { title: 'Lune’s full reading', start: 'Generate reading', retry: 'Try again', failed: 'Something went wrong while preparing your reading.',
    pending: 'Your purchased reading is ready to generate.', generating: 'Lune is preparing your reading.', unavailable: 'Your reading is unavailable right now.' },
}

export default function PaidReading() {
  const [result, setResult] = useState<Result>({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const language = (result.reading?.locale ?? navigator.language.slice(0, 2)) as keyof typeof messages
  const copy = messages[language] ?? messages.en
  useEffect(() => {
    if (busy || !['loading', 'generating'].includes(result.status)) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal })
        const next = await response.json() as Result
        if (controller.signal.aborted) return
        setResult(next)
        if (next.status === 'generating') timer = setTimeout(refresh, 3000)
      } catch {
        if (!controller.signal.aborted) setResult({ status: 'unavailable' })
      }
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [result.status, busy])

  async function generate() {
    setBusy(true)
    try {
      const response = await fetch(endpoint, { method: 'POST' })
      setResult(await response.json() as Result)
    } catch {
      setResult({ status: 'unavailable' })
    } finally {
      setBusy(false)
    }
  }

  return <main style={{ maxWidth: '46rem', margin: '3rem auto', padding: '0 1.5rem', lineHeight: 1.8 }} lang={language}>
    <h1>{copy.title}</h1>
    {result.reading ? <>
      <p>{result.reading.greeting}</p>
      {result.reading.chapters.map(chapter => <section key={chapter.id}>
        <h2>{chapter.id}. {chapter.subtitle}</h2>
        {chapter.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </section>)}
    </> : <>
      <p role="status">{busy || result.status === 'loading' || result.status === 'generating' ? copy.generating
        : result.status === 'pending' ? copy.pending : result.status === 'failed' ? copy.failed : copy.unavailable}</p>
      {['pending', 'failed'].includes(result.status) && <button disabled={busy} onClick={() => void generate()}>
        {result.status === 'pending' ? copy.start : copy.retry}
      </button>}
    </>}
  </main>
}
