import { useEffect, useState } from 'react'
import type { Locale } from '../i18n'
import { readPurchasedResult, type PublishedReading } from '../lib/product/purchasedReading'
import ResultChapter from './result/ResultChapter'

const labels = {
  ko: ['통변 불러오는 중', '통변을 불러오지 못했습니다.'],
  ja: ['鑑定を読み込み中', '鑑定を読み込めませんでした。'],
  en: ['Loading your reading', 'Your reading could not be loaded.'],
}

export default function PurchasedReading({ id, locale }: { id: string; locale: Locale }) {
  const [reading, setReading] = useState<PublishedReading>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    async function load(generate: boolean, remaining: number) {
      try {
        const result = await readPurchasedResult(id, undefined, generate)
        if (!active) return
        if (result) setReading(result)
        else if (remaining > 0) timer = setTimeout(() => void load(false, remaining - 1), 3000)
        else setFailed(true)
      } catch {
        if (active) setFailed(true)
      }
    }
    void readPurchasedResult(id).then(result => {
      if (!active) return
      if (result) setReading(result)
      else void load(true, 60)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false; clearTimeout(timer) }
  }, [id])
  if (!reading) return <p role="status">{labels[locale][failed ? 1 : 0]}</p>
  return <section className="result-screen" lang={reading.locale}>
    {reading.greeting && <h1>{reading.greeting}</h1>}
    <div className="result-content result-chapters">
      {reading.chapters.map((chapter, index) => <ResultChapter key={index} number={index + 1}
        title={chapter.subtitle} paragraphs={chapter.paragraphs.map(text => ({ text }))} />)}
    </div>
  </section>
}
