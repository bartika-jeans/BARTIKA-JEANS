import { DeviceEnrollment } from "@/app/settings/device-enrollment";

/**
 * First-run card for a device that has not been paired yet. It carries the one field the shop
 * owner has to fill: the enrollment code from the admin. Without this the till sells offline
 * forever and nothing reaches the cloud.
 */
export function PairingCard() {
  return (
    <section className="panel mt-5 space-y-3 p-5">
      <div>
        <h3 className="font-black">اربط الجهاز بالمتجر</h3>
        <p className="muted text-sm leading-6">
          الجهاز ده لسه مش مربوط بالسحابة، فالمخزون والفواتير بتتسجل عليه لوحده. خد كود التسجيل من
          الإعدادات على الموقع (تسجيل جهاز) واكتبه هنا مرة واحدة، وبعد كده الجهاز بيسجل نفسه ويبعت
          كل حاجة لوحده.
        </p>
      </div>
      <DeviceEnrollment />
    </section>
  );
}
