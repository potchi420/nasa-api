import DateForm from '../overlay/DateForm'

export default function Home({ onPick, problem }: { onPick: (day: string) => void; problem: string | null }) {
  return (
    <main className="relative flex min-h-svh flex-col justify-end px-6 pt-[42svh] pb-10 sm:px-12 lg:justify-center lg:py-16">
      <div className="lens max-w-xl">
        <h1 className="display text-[clamp(2.75rem,7vw,5.5rem)]">The sky on your day</h1>
        <p className="mt-5 mb-8 max-w-md text-lg text-dust">
          Pick a birthday, or any date since 1900. The planets will wind back to where they stood, then you'll drop in on Earth.
        </p>
        <DateForm action="Wind back the sky" onPick={onPick} problem={problem} />
      </div>
    </main>
  )
}
