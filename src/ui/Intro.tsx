import DateForm from './DateForm'

export default function Intro({ problem, ready, onPick, onExplore }: { problem: string | null; ready: boolean; onPick: (day: string) => void; onExplore: () => void }) {
  return (
    <main className="pointer-events-none absolute inset-0 flex flex-col justify-end p-5 pb-8 md:justify-center md:p-16">
      <div className="lens pointer-events-auto max-w-lg">
        <h1 className="display text-[clamp(2.3rem,5.2vw,4.4rem)]">What was space doing on your day?</h1>
        <p className="mt-4 mb-7 max-w-md text-lg text-dust max-md:hidden">Enter a birthday or any date since 1900. The whole solar system turns back to it, with NASA's pictures and records from that day.</p>
        <div className="max-md:mt-6"><DateForm action="Take me there" onPick={onPick} problem={problem} /></div>
        <button type="button" className="quiet mt-5" disabled={!ready} onClick={onExplore}>Or look around as it is now</button>
      </div>
    </main>
  )
}
