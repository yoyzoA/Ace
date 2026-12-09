import { siteConfig } from '../data/siteConfig';
import { isChristmasSeason } from '../data/christmas';

// During the Christmas season (dates in data/christmas.js) the logo wears a Santa hat.
// The festive version is taller, so it gets its own size.
const FESTIVE_LOGO = '/ace-logo-christmas.webp';

const Logo = ({ className = 'h-11', festiveClassName }) => {
  const festive = isChristmasSeason();
  return (
    <>
      <img
        src={festive ? FESTIVE_LOGO : siteConfig.logoMark || siteConfig.logo}
        alt={`${siteConfig.name} logo`}
        className={`${festive && festiveClassName ? festiveClassName : className} w-auto object-contain`}
        width={festive ? 640 : 793}
        height={festive ? 367 : 283}
      />
      <span className="sr-only">{siteConfig.name}</span>
    </>
  );
};

export default Logo;
