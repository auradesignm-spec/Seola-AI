import type { TrackMode } from '../types/seola';

interface CloudMeshProps {
  track: TrackMode;
}

export function CloudMesh({ track }: CloudMeshProps) {
  const isSme = track === 'sme';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 pointer-events-none overflow-hidden select-none"
    >
      {/* Primary NBO Royal Blue / Deep Navy Upper Halo */}
      <div
        className={`mesh-orb-a absolute -top-36 start-[-8%] w-[540px] h-[540px] rounded-full blur-3xl transition-colors duration-700 ${
          isSme
            ? 'bg-[radial-gradient(circle,rgba(147,197,253,0.48)_0%,rgba(167,243,208,0.2)_55%,transparent_75%)] dark:bg-[radial-gradient(circle,rgba(15,82,186,0.34)_0%,rgba(0,135,81,0.12)_55%,transparent_75%)]'
            : 'bg-[radial-gradient(circle,rgba(147,197,253,0.42)_0%,rgba(203,213,225,0.22)_55%,transparent_75%)] dark:bg-[radial-gradient(circle,rgba(30,58,138,0.38)_0%,rgba(15,82,186,0.16)_55%,transparent_75%)]'
        }`}
      />

      {/* Secondary Complementary NBO Green / Subtle Crimson Tint Halo */}
      <div
        className={`mesh-orb-b mesh-orb-mobile-hide absolute top-[28%] end-[-10%] w-[560px] h-[560px] rounded-full blur-3xl transition-colors duration-700 ${
          isSme
            ? 'bg-[radial-gradient(circle,rgba(167,243,208,0.36)_0%,rgba(254,205,211,0.16)_55%,transparent_75%)] dark:bg-[radial-gradient(circle,rgba(0,135,81,0.24)_0%,rgba(15,82,186,0.1)_55%,transparent_75%)]'
            : 'bg-[radial-gradient(circle,rgba(254,205,211,0.26)_0%,rgba(147,197,253,0.18)_55%,transparent_75%)] dark:bg-[radial-gradient(circle,rgba(15,82,186,0.24)_0%,rgba(0,135,81,0.1)_55%,transparent_75%)]'
        }`}
      />

      {/* Lower Grounding Halo */}
      <div
        className={`mesh-orb-a mesh-orb-mobile-hide absolute bottom-[-16%] start-[22%] w-[460px] h-[460px] rounded-full blur-3xl transition-colors duration-700 ${
          isSme
            ? 'bg-[radial-gradient(circle,rgba(147,197,253,0.34)_0%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(15,82,186,0.22)_0%,transparent_72%)]'
            : 'bg-[radial-gradient(circle,rgba(167,243,208,0.26)_0%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(30,58,138,0.24)_0%,transparent_72%)]'
        }`}
      />
    </div>
  );
}
