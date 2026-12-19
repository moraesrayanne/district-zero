import { OTPInput, OTPInputContext, REGEXP_ONLY_DIGITS } from 'input-otp';
import { useContext, type ComponentProps, type Ref } from 'react';

import { cn } from '@/shared/utils/cn';

const OTP_LENGTH = 6;

// Defaults for the 6-digit code: numeric keyboard on the phone, the code suggested by the
// system, and only digits accepted (also when pasting).
function InputOTP({ className, containerClassName, ...props }: ComponentProps<typeof OTPInput>) {
  return (
    <OTPInput
      data-slot="input-otp"
      pattern={REGEXP_ONLY_DIGITS}
      inputMode="numeric"
      autoComplete="one-time-code"
      containerClassName={cn(
        'w-full has-disabled:opacity-60',
        'has-[input[aria-invalid=true]]:[&_[data-slot=input-otp-slot]]:border-danger',
        containerClassName,
      )}
      className={cn('disabled:cursor-not-allowed', className)}
      {...props}
    />
  );
}

function InputOTPGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="input-otp-group"
      className={cn('grid w-full grid-cols-6 gap-2', className)}
      {...props}
    />
  );
}

function InputOTPSlot({ index, className, ...props }: ComponentProps<'div'> & { index: number }) {
  const { char, hasFakeCaret, isActive } = useContext(OTPInputContext).slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      // The design writes height: 54px, but its boxes are content-box, so they render 56 px tall
      // with the border: this one is border-box, so 56 is what matches.
      className={cn(
        'relative flex h-14 items-center justify-center rounded-[9px] border border-border-strong bg-surface-1 font-mono text-[22px] font-medium text-text',
        'data-[active=true]:border-text data-[active=true]:shadow-field-focus',
        className,
      )}
      {...props}
    >
      {char}
      {hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-[22px] w-[1.5px] animate-caret-blink bg-text motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}

type OtpInputProps = Pick<
  ComponentProps<'input'>,
  | 'id'
  | 'name'
  | 'autoFocus'
  | 'disabled'
  | 'aria-label'
  | 'aria-labelledby'
  | 'aria-describedby'
  | 'aria-invalid'
> & {
  ref?: Ref<HTMLInputElement>;
  value?: string;
  onChange?: (value: string) => void;
  onComplete?: (value: string) => void;
};

// The ready-made code field: six slots in a row. Pass `aria-label` or an associated label.
function OtpInput(props: OtpInputProps) {
  return (
    <InputOTP maxLength={OTP_LENGTH} {...props}>
      <InputOTPGroup>
        {Array.from({ length: OTP_LENGTH }, (_, index) => (
          <InputOTPSlot key={index} index={index} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}

export { InputOTP, InputOTPGroup, InputOTPSlot, OtpInput };
