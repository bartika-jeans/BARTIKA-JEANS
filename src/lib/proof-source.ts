/**
 * Where a deposit proof can be read from.
 *
 * The website has the Cloudinary credentials and reads the proof directly. The packaged
 * Windows app never carries them (a secret in an installer is a secret anyone can extract),
 * so it asks the shop's own server with the device token it already holds. When neither is
 * possible the screen has to say why in a sentence, not show a broken image.
 */
export type ProofSource = "cloudinary" | "device" | "none";

export function proofSource(input: {
  cloudinaryConfigured: boolean;
  deviceToken?: string | null;
  cloudUrl?: string | null;
}): ProofSource {
  if (input.cloudinaryConfigured) return "cloudinary";
  if (input.deviceToken && input.cloudUrl) return "device";
  return "none";
}

export type ProofFailure = "unconfigured" | "offline" | "missing" | "unauthorized";

/** The sentence the box shows. Same wording for screen and print. */
export function proofMessage(failure: ProofFailure): string {
  switch (failure) {
    case "offline":
      return "مش قادر أجيب صورة الإيصال: مفيش اتصال بالإنترنت. الصورة محفوظة على السيرفر وهتظهر أول ما النت يرجع.";
    case "missing":
      return "مفيش صورة إيصال محفوظة للطلب ده على السيرفر.";
    case "unauthorized":
      return "الجهاز مش مسجّل عند المتجر، فمش قادر يفتح صورة الإيصال. سجّل الجهاز من الإعدادات.";
    case "unconfigured":
    default:
      return "صورة الإيصال محفوظة على السيرفر، والجهاز مش متظبط يفتحها. اتصل بالدعم.";
  }
}
