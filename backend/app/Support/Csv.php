<?php

namespace App\Support;

/** Helpers for CSV downloads made from what people typed into website forms. */
class Csv
{
    /** Text from a public form must not run as a formula when the CSV is opened in a spreadsheet. */
    public static function safe(mixed $value): string
    {
        $text = (string) ($value ?? '');

        return $text !== '' && in_array($text[0], ['=', '+', '-', '@', "\t", "\r"], true) ? "'" . $text : $text;
    }
}
