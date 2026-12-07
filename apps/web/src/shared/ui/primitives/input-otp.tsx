import { OTPInput, OTPInputContext, REGEXP_ONLY_DIGITS } from 'input-otp';
import { useContext, type ComponentProps } from 'react';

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
      containerClassName={cn('flex items-center gap-2 has-disabled:opacity-50', containerClassName)}
      className={cn('disabled:cursor-not-allowed', className)}
      {...props}
    />
  );
}

function InputOTPGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div data-slot="input-otp-group" className={cn('flex items-center', className)} {...props} />
  );
}

function InputOTPSlot({ index, className, ...props }: ComponentProps<'div'> & { index: number }) {
  const { char, hasFakeCaret, isActive } = useContext(OTPInputContext).slots[index] ?? {};

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(
        'relative flex h-12 w-10 items-center justify-center border-y border-r bg-surface-1 font-mono text-lg text-text-1 first:rounded-l-md first:border-l last:rounded-r-md',
        'data-[active=true]:z-10 data-[active=true]:ring-2 data-[active=true]:ring-focus',
        className,
      )}
      {...props}
    >
      {char}
      {hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-5 w-px animate-caret-blink bg-text-1 motion-reduce:animate-none" />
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
