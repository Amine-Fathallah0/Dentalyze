import { useTheme } from 'next-themes';
import FloatingImageBackground from './FloatingImageBackground';
import { getFloatingAssetsByTheme } from './floatingImageAssets';

/* The landing page's backdrop behind the sign-in screens: the floating
   tooth images and the three drifting orbs, so the two read as one product. */
const AuthBackdrop: React.FC = () => {
  const { resolvedTheme } = useTheme();

  return (
    <div className="authx-backdrop" aria-hidden="true">
      <FloatingImageBackground imageUrls={getFloatingAssetsByTheme(resolvedTheme)} cursorStrength={28} />
      <div className="landing-orbs">
        <span className="orb orb-1" />
        <span className="orb orb-2" />
        <span className="orb orb-3" />
      </div>
    </div>
  );
};

export default AuthBackdrop;
